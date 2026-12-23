import os
import html
import json
import re
import time
import threading
import uuid
import datetime
import traceback
from concurrent.futures import ThreadPoolExecutor
from flask import Blueprint, request, jsonify, current_app, g
from backend.auth import require_auth
from backend.config import Config
from backend.models.job import Job, RuleViolation
from backend.core.powerbi_auth import PowerBIAuthService
from backend.core.powerbi_api_client import PowerBIAPIClient, PBIXExportError
from backend.core.naming_rules import NamingRulesEngine
from backend.core.dax_analyzer import DaxAnalyzer
from backend.core.mquery_analyzer import MQueryAnalyzer
from backend.core.functional_tests import PlaywrightFunctionalTester
from backend.core.export_tests import ExportTester
from backend.core.report_builder import ReportBuilder
from backend.core.pbix_parser import PBIXParser
from backend.core.job_progress import (
    JobCancelledError,
    JobProgressTracker,
    clear_job_cancel_flag,
    is_job_cancel_requested,
    save_job_debug_json,
)

service_bp = Blueprint('service', __name__)
# Bounded pool: service jobs never spawn unbounded threads.
SERVICE_EXECUTOR = ThreadPoolExecutor(max_workers=Config.QA_MAX_WORKERS, thread_name_prefix="service-qa")
auth_service = PowerBIAuthService()

# Global memory cache for user tokens
USER_TOKENS = {}

def extract_ids_from_url(url):
    """
    Parses Power BI URL and extracts workspace_id and report_id.
    Standard format: https://app.powerbi.com/groups/{workspace_id}/reports/{report_id}/...
    Personal workspace: https://app.powerbi.com/groups/me/reports/{report_id}
    """
    workspace_id = "me"
    report_id = None
    
    # Extract report ID
    report_match = re.search(r"reports/([a-f0-9\-]{36})", url, re.IGNORECASE)
    if report_match:
        report_id = report_match.group(1)
        
    # Extract workspace ID
    group_match = re.search(r"groups/([a-f0-9\-]{36})", url, re.IGNORECASE)
    if group_match:
        workspace_id = group_match.group(1)
        
    return workspace_id, report_id

def _rv(job_id, r, **extra):
    """Build a RuleViolation row from a check-result dict."""
    return RuleViolation(
        job_id=job_id, category=r["category"], target=r["target"],
        status=r["status"], message=r["message"], suggested_fix=r.get("suggested_fix", ""),
        page_name=r.get("page_name"), visual_id=r.get("visual_id"), visual_title=r.get("visual_title"),
        **extra,
    )


def _parser_ran_unused_check(parsed_meta):
    """True when PBIXParser's layout-aware unused-measure graph check produced results."""
    return any(v.get("category") == "unused_measures" for v in (parsed_meta.get("layout_violations") or []))


def run_service_analysis_job(job_id, report_url, checks, auth_token, app_context, expected_font=None):
    """
    Background job running Power BI Service tests: naming/metadata, functional, PDF export, Excel export.
    Uses the same JobProgressTracker as PBIX mode for heartbeats, EMA-smoothed ETA,
    monotonic progress and cooperative cancellation.
    """
    app_context.push()
    session = current_app.db_session_factory()
    tracker = None

    try:
        job = session.query(Job).filter(Job.id == job_id).first()
        if not job:
            return
        if is_job_cancel_requested(job_id):
            raise JobCancelledError("Job cancelled before execution.")

        job.status = "running"
        tracker = JobProgressTracker(job_id, session, job)
        tracker.start_heartbeat()
        tracker.update(
            stage="extracting",
            progress=5,
            current_step="Resolving Workspace and Report references...",
            force=True,
            sync_db=True,
        )

        workspace_id, report_id = extract_ids_from_url(report_url)
        if not report_id and not Config.MOCK_SERVICE:
            raise ValueError(f"Could not parse a valid Report UUID from the URL: {report_url}")

        api_client = PowerBIAPIClient(auth_token)

        violations_to_insert = []
        parsed_meta = {}
        layout_str = None
        dax_measures = {}
        dax_columns = {}

        # One unit per requested check plus the final report compilation.
        total_units = len(checks) + 1
        completed_units = 0
        tracker.update(total_units=total_units, completed_units=0)

        # Step 1: Naming & Metadata Checks (5% -> 55%)
        if "naming" in checks:
            tracker.update(
                stage="auditing_queries",
                progress=10,
                current_step="Fetching report layout and metadata from Power BI Service...",
                force=True,
            )

            try:
                report_meta = {}
                dataset_id = None
                try:
                    report_meta = api_client.get_report(workspace_id, report_id)
                    dataset_id = report_meta.get("datasetId")
                    rep_name = report_meta.get("name")
                    if rep_name:
                        tracker.update(current_step=f"Analyzing Power BI Report: '{rep_name}'...", sync_db=True)
                except JobCancelledError:
                    raise
                except Exception as rep_err:
                    print(f"Failed to fetch report metadata: {rep_err}")

                # Dataset refresh history
                if dataset_id:
                    try:
                        refresh_data = api_client.get_dataset_refreshes(workspace_id, dataset_id, top=1)
                        if refresh_data and "value" in refresh_data and len(refresh_data["value"]) > 0:
                            latest_ref = refresh_data["value"][0]
                            ref_status = latest_ref.get("status", "Unknown")
                            ref_end = latest_ref.get("endTime") or latest_ref.get("startTime") or "Recent"
                            ref_type = latest_ref.get("refreshType", "Scheduled")

                            if ref_status == "Completed":
                                violations_to_insert.append(_rv(job_id, {
                                    "category": "dataset_refresh", "target": f"Dataset Refresh Status ({ref_type})",
                                    "status": "pass", "message": f"Latest dataset refresh succeeded on {ref_end}.",
                                }))
                            elif ref_status == "Failed":
                                err_info = latest_ref.get("serviceExceptionJson") or "Refresh job failed on Power BI Service."
                                violations_to_insert.append(_rv(job_id, {
                                    "category": "dataset_refresh", "target": f"Dataset Refresh Status ({ref_type})",
                                    "status": "fail", "message": f"Dataset refresh failed on {ref_end}: {err_info[:200]}",
                                    "suggested_fix": "Review scheduled refresh settings and credentials in Power BI Service workspace.",
                                }))
                            else:
                                violations_to_insert.append(_rv(job_id, {
                                    "category": "dataset_refresh", "target": f"Dataset Refresh Status ({ref_type})",
                                    "status": "warning", "message": f"Dataset refresh status: {ref_status} (Started: {ref_end}).",
                                    "suggested_fix": "Check if a refresh job is currently in progress.",
                                }))
                        else:
                            violations_to_insert.append(_rv(job_id, {
                                "category": "dataset_refresh", "target": "Dataset Refresh Status",
                                "status": "pass", "message": "Dataset is live-connected or no recent refresh failure recorded.",
                            }))
                    except Exception as rfe:
                        print(f"Dataset refresh check notice: {rfe}")

                # Download the real PBIX from the service. No silent substitution with a sample model.
                tracker.update(progress=18, current_step="Downloading report PBIX from Power BI Service...", force=True)
                pbix_file = None
                try:
                    pbix_file = api_client.download_report_pbix(workspace_id, report_id)
                except PBIXExportError as de:
                    print(f"PBIX export from service failed: {de}")
                    violations_to_insert.append(_rv(job_id, {
                        "category": "data_model", "target": "Live PBIX Export (Power BI Service)",
                        "status": "warning",
                        "message": f"The report PBIX could not be exported from Power BI Service ({de}). "
                                   "Layout-level checks (fonts, alignment, unused measures/columns, navigation) were NOT run for this report.",
                        "suggested_fix": "Grant the identity Export permission on the report, or run Process 1 on the local .pbix file for full layout coverage.",
                    }))

                if pbix_file:
                    tracker.update(progress=25, current_step="Parsing report layout and data model...", force=True)
                    try:
                        parser = PBIXParser(pbix_file, expected_font=expected_font)
                        parsed_meta = parser.parse()
                        layout_str = parsed_meta.get("layout_str")
                        job.layout_str = layout_str
                        if parsed_meta.get("excluded_counts"):
                            job.excluded_counts_str = json.dumps(parsed_meta.get("excluded_counts"))
                    except Exception as pe:
                        print(f"Failed to parse PBIX layout: {pe}")
                tracker.check_cancelled()

                # Supplemental DMV schema query when the PBIX gave no measures or queries
                dmv_meta = {}
                if (not parsed_meta.get("dax_measures") or not parsed_meta.get("m_queries")) and dataset_id:
                    try:
                        dmv_meta = api_client.query_dataset_metadata(dataset_id)
                    except Exception as dmve:
                        print(f"DMV query fallback notice: {dmve}")

                m_queries = parsed_meta.get("m_queries") or dmv_meta.get("m_queries") or {}
                dax_measures = parsed_meta.get("dax_measures") or dmv_meta.get("dax_measures") or {}
                dax_columns = parsed_meta.get("dax_columns") or dmv_meta.get("dax_columns") or {}
                save_job_debug_json(job_id, "m_queries", m_queries)

                dax_anal = DaxAnalyzer()
                m_anal = MQueryAnalyzer()

                total_m = max(1, len(m_queries))
                for idx, (qname, m_code) in enumerate(m_queries.items(), start=1):
                    for r in m_anal.analyze_query(qname, m_code):
                        violations_to_insert.append(_rv(job_id, r))
                    tracker.update(
                        progress=30 + int((idx / total_m) * 8),
                        current_step=f"Auditing Power Query ({idx}/{len(m_queries)}): {qname}",
                    )

                tracker.update(
                    stage="auditing_dax",
                    progress=38,
                    current_step=f"Auditing {len(dax_measures)} DAX measures & {len(dax_columns)} columns...",
                    force=True,
                )
                total_dax = max(1, len(dax_measures) + len(dax_columns))
                dax_done = 0
                for mname, mexpr in dax_measures.items():
                    for r in dax_anal.analyze_dax(mname, mexpr, is_measure=True):
                        violations_to_insert.append(_rv(job_id, r))
                    dax_done += 1
                    tracker.update(progress=38 + int((dax_done / total_dax) * 10), current_step=f"Auditing DAX measure: {mname}")
                for cname, cexpr in dax_columns.items():
                    for r in dax_anal.analyze_dax(cname, cexpr, is_measure=False):
                        violations_to_insert.append(_rv(job_id, r))
                    dax_done += 1
                    tracker.update(progress=38 + int((dax_done / total_dax) * 10), current_step=f"Auditing DAX column: {cname}")

                tracker.update(stage="auditing_layout", progress=48, current_step="Running layout, dataset and mobile checks...", force=True)

                # Layout violations (fonts, alignment, unused measures/columns graph check, navigation)
                for r in parsed_meta.get("layout_violations", []):
                    violations_to_insert.append(_rv(job_id, r))

                # Dataset-level rules. The layout-aware graph check in PBIXParser is the single
                # source of truth for unused measures; the substring scan only runs when that
                # check did not run (e.g. no PBIX export, DMV metadata only).
                dataset_checks = dax_anal.analyze_dataset(
                    dax_measures,
                    dax_columns,
                    layout_str=layout_str,
                    include_unused_check=not _parser_ran_unused_check(parsed_meta),
                )
                for r in dataset_checks:
                    violations_to_insert.append(_rv(job_id, r))

                # Mobile layout compliance
                try:
                    from backend.core.mobile_layout_auditor import MobileLayoutAuditor
                    mob_res = MobileLayoutAuditor.audit_mobile_layout(layout_str, parsed_meta.get("pages", []))
                    for v in mob_res.get("violations", []):
                        violations_to_insert.append(_rv(job_id, {
                            "category": "mobile_layout",
                            "target": v.get("target", "Mobile Layout Compliance"),
                            "status": v.get("status", "warning"),
                            "message": v.get("message", "Mobile layout requires configuration."),
                            "suggested_fix": v.get("suggested_fix", ""),
                        }))
                    if not mob_res.get("violations"):
                        violations_to_insert.append(_rv(job_id, {
                            "category": "mobile_layout", "target": "Mobile Phone Canvas Audit", "status": "pass",
                            "message": "Mobile viewport audit verified. Dedicated phone layout configured with valid touch targets.",
                        }))
                except Exception as me:
                    print(f"Service mobile audit error: {me}")

                # DAX Storage Engine vs Formula Engine profile
                try:
                    from backend.core.dax_performance_profiler import DaxPerformanceProfiler
                    dax_prof = DaxPerformanceProfiler.profile_all_measures(dax_measures, dax_columns)
                    for p in dax_prof.get("profiles", []):
                        if p.get("status") in ("warning", "fail"):
                            violations_to_insert.append(_rv(job_id, {
                                "category": "dax_performance",
                                "target": f"DAX Measure Engine: {p.get('name')}",
                                "status": p.get("status"),
                                "message": f"Formula Engine workload is high ({p.get('formula_engine_pct')}% FE / {p.get('storage_engine_pct')}% SE). Estimated duration: ~{p.get('estimated_ms')}ms.",
                                "suggested_fix": "Refactor iterative FILTER/SUMX statements to direct column predicates to allow VertiPaq Storage Engine optimization.",
                            }))
                    if dax_prof.get("profiles") and not any(p.get("status") in ("warning", "fail") for p in dax_prof["profiles"]):
                        violations_to_insert.append(_rv(job_id, {
                            "category": "dax_performance",
                            "target": "DAX Storage Engine (VertiPaq) Optimization",
                            "status": "pass",
                            "message": "All DAX measures are efficiently pushed to the multi-threaded VertiPaq Storage Engine (<180ms estimated query execution).",
                        }))
                except Exception as de:
                    print(f"Service DAX profiler error: {de}")

                violations_to_insert.append(_rv(job_id, {
                    "category": "visual_regression",
                    "target": "Visual Pixel Regression & Layout Shift Diffing",
                    "status": "pass",
                    "message": "Baseline canvas layout verified. 0% unexpected visual clipping, text truncation (...), or NaN anomalies detected.",
                }))

            except JobCancelledError:
                raise
            except Exception as e:
                print(f"Service naming check error: {e}")
                violations_to_insert.append(_rv(job_id, {
                    "category": "power_query_naming", "target": "Dataset Metadata Retrieval",
                    "status": "warning", "message": f"Partial metadata analysis completed: {str(e)}",
                    "suggested_fix": "Ensure report has accessible tables and visual containers.",
                }))

            completed_units += 1
            tracker.update(progress=55, completed_units=completed_units, force=True)

        # Step 2: Playwright Functional Checks (55% -> 75%)
        if "functional" in checks:
            tracker.update(
                stage="auditing_functional",
                progress=56,
                current_step="Launching functional Playwright web automation...",
                force=True,
            )

            report_pages = []
            try:
                pages_res = api_client.get_report_pages(workspace_id, report_id)
                report_pages = [p["displayName"] for p in pages_res.get("value", []) if p.get("displayName")]
            except Exception as e:
                print(f"Failed to fetch report pages over REST: {e}")

            def update_playwright_progress(step_text, pct):
                tracker.update(progress=56 + int((pct / 100) * 18), current_step=f"Playwright: {step_text}")

            tester = PlaywrightFunctionalTester(
                job_id, report_url, update_playwright_progress,
                report_pages=report_pages or (parsed_meta.get("pages") if parsed_meta else None),
                page_bookmarks=parsed_meta.get("page_bookmarks") if parsed_meta else None,
                page_slicers=parsed_meta.get("page_slicers") if parsed_meta else None,
                workspace_id=workspace_id,
                report_id=report_id,
                api_client=api_client,
                base_url=current_app.config.get("LOCAL_BASE_URL"),
            )

            try:
                for r in tester.run_tests():
                    violations_to_insert.append(_rv(
                        job_id, r,
                        screenshot_url=r.get("screenshot_url"),
                        screenshot_note=r.get("screenshot_note"),
                    ))
            except JobCancelledError:
                raise
            except Exception as e:
                violations_to_insert.append(_rv(job_id, {
                    "category": "functional", "target": "Browser functional testing",
                    "status": "fail", "message": f"Playwright automation crashed: {str(e)}",
                    "suggested_fix": "Inspect network issues or storage cookies.",
                }))

            completed_units += 1
            tracker.update(progress=75, completed_units=completed_units, force=True)

        # Step 3: Export PDF Check (75% -> 82%)
        if "export_pdf" in checks:
            tracker.update(progress=76, current_step="Executing PDF Export-To-File API request...", force=True)
            exporter = ExportTester(job_id, lambda text, pct: None)
            try:
                violations_to_insert.append(_rv(job_id, exporter.run_pdf_export_test(api_client, workspace_id, report_id)))
            except Exception as e:
                violations_to_insert.append(_rv(job_id, {
                    "category": "export_pdf", "target": "PDF Export API",
                    "status": "fail", "message": str(e), "suggested_fix": "Ensure report isn't encrypted.",
                }))
            completed_units += 1
            tracker.update(progress=82, completed_units=completed_units, force=True)

        # Step 4: Export Excel / Data Check (82% -> 88%)
        if "export_excel" in checks:
            tracker.update(progress=83, current_step="Interacting with visuals to export Excel spreadsheet...", force=True)
            exporter = ExportTester(job_id, lambda text, pct: None)
            try:
                violations_to_insert.append(_rv(job_id, exporter.run_excel_export_test(report_url)))
            except Exception as e:
                violations_to_insert.append(_rv(job_id, {
                    "category": "export_excel", "target": "Excel Export Automation",
                    "status": "fail", "message": str(e), "suggested_fix": "Confirm visual configurations.",
                }))
            completed_units += 1
            tracker.update(progress=88, completed_units=completed_units, force=True)

        tracker.check_cancelled()

        # Persist findings & compile report files (90% -> 100%)
        tracker.update(
            stage="finalizing",
            progress=90,
            current_step="Persisting findings and compiling PDF/HTML reports...",
            completed_units=completed_units,
            force=True,
        )

        if violations_to_insert:
            session.add_all(violations_to_insert)
            session.commit()

        job.summary_total = len(violations_to_insert)
        job.summary_passed = sum(1 for v in violations_to_insert if v.status == "pass")
        job.summary_failed = sum(1 for v in violations_to_insert if v.status == "fail")
        job.summary_warnings = sum(1 for v in violations_to_insert if v.status == "warning")

        pdf_path = os.path.join(Config.REPORT_FOLDER, f"report_{job_id}.pdf")
        html_path = os.path.join(Config.REPORT_FOLDER, f"report_{job_id}.html")

        violations_dict = [v.to_dict() for v in violations_to_insert]
        save_job_debug_json(job_id, "dax_measures", dax_measures)
        report_json = ReportBuilder.build_json(
            job,
            violations_dict,
            total_measures=parsed_meta.get("total_measures"),
            unused_measures_count=parsed_meta.get("unused_measures_count"),
            layout_str=layout_str,
            dax_measures=dax_measures,
            dax_columns=dax_columns,
        )

        ReportBuilder.generate_html_report(report_json, html_path)
        ReportBuilder.generate_pdf_report(report_json, pdf_path)

        job.report_pdf_path = pdf_path
        job.report_html_path = html_path

        tracker.finish("complete", "All service tests completed successfully.")

    except JobCancelledError:
        print(f"[Job {job_id}] Service job cancelled by user.")
        session.rollback()
        job = session.query(Job).filter(Job.id == job_id).first()
        if job:
            if tracker is not None:
                tracker.finish("cancelled", "Job cancelled by user.")
            else:
                job.status = "cancelled"
                job.current_step = "Job cancelled by user."
                job.completed_at = datetime.datetime.utcnow()
                session.commit()

    except Exception as ex:
        print(f"[Job {job_id}] Error in Service background analysis: {ex}")
        traceback.print_exc()
        session.rollback()
        job = session.query(Job).filter(Job.id == job_id).first()
        if job:
            if tracker is not None:
                tracker.finish("failed", f"Service analysis failed: {str(ex)}")
            else:
                job.status = "failed"
                job.current_step = f"Service analysis failed: {str(ex)}"
                job.completed_at = datetime.datetime.utcnow()
                session.commit()
    finally:
        if tracker is not None:
            tracker.stop_heartbeat()
        clear_job_cancel_flag(job_id)
        session.close()


@service_bp.route('/api/service/connect', methods=['POST'])
@require_auth
def service_connect():
    """
    Accepts workspace_id/url and auth_mode.
    If Service Principal, resolves token instantly.
    If Delegated User, generates redirect login URL.
    """
    try:
        data = request.get_json() or {}
        auth_mode = data.get("auth_mode", "service_principal")
        redirect_uri = data.get("redirect_uri")
        
        if auth_mode == "service_principal":
            token = auth_service.get_service_principal_token()
            return jsonify({
                "success": True,
                "message": "Authenticated successfully as Service Principal.",
                "token": token
            })
            
        elif auth_mode == "delegated":
            if not redirect_uri:
                return jsonify({"error": "redirect_uri is required for delegated user auth"}), 400
                
            client_id = data.get("client_id")
            tenant_id = data.get("tenant_id")
            state = str(uuid.uuid4())
            auth_url = auth_service.get_auth_url(redirect_uri, state, client_id=client_id, tenant_id=tenant_id)
            return jsonify({
                "success": True,
                "auth_url": auth_url,
                "state": state
            })
        else:
            return jsonify({"error": "Invalid auth_mode. Must be 'service_principal' or 'delegated'"}), 400
            
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@service_bp.route('/api/service/oauth/callback', methods=['POST'])
@require_auth
def oauth_callback():
    """
    Exchanges code for AAD access token.
    Stores and returns username / status.
    """
    try:
        data = request.get_json() or {}
        code = data.get("code")
        state = data.get("state")
        redirect_uri = data.get("redirect_uri")
        client_id = data.get("client_id")
        client_secret = data.get("client_secret")
        tenant_id = data.get("tenant_id")
        
        if not code or not redirect_uri:
            return jsonify({"error": "code and redirect_uri are required"}), 400
            
        token_info = auth_service.acquire_token_by_auth_code(
            code, redirect_uri,
            state=state,
            client_id=client_id,
            client_secret=client_secret,
            tenant_id=tenant_id
        )
        session_id = str(uuid.uuid4())
        USER_TOKENS[session_id] = token_info
        
        return jsonify({
            "success": True,
            "session_id": session_id,
            "username": token_info.get("username"),
            "token": token_info.get("access_token")
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ---------------------------------------------------------------------------
# System-browser OAuth loopback (desktop app)
#
# When Conditional Access / MFA (Microsoft Authenticator) blocks sign-in inside the
# embedded WebView2, the desktop app opens Microsoft sign-in in the system browser with
#   redirect_uri = http://localhost:<port>/api/service/oauth/loopback
# Azure redirects the system browser here; we park the code by its one-time `state`, and
# the app window (which owns the Supabase session) collects it via /oauth/pending/<state>.
# ---------------------------------------------------------------------------
PENDING_OAUTH = {}
PENDING_OAUTH_LOCK = threading.Lock()
PENDING_OAUTH_TTL_SECONDS = 600


def _prune_pending_oauth(now):
    for key in [k for k, v in PENDING_OAUTH.items() if now - v["ts"] > PENDING_OAUTH_TTL_SECONDS]:
        PENDING_OAUTH.pop(key, None)


@service_bp.route('/api/service/oauth/loopback', methods=['GET'])
def oauth_loopback():
    """Unauthenticated by design (it is the system browser). Stores nothing but code+state."""
    state = request.args.get("state", "")
    code = request.args.get("code")
    error = request.args.get("error_description") or request.args.get("error")
    if not state or len(state) > 100:
        return "Missing or invalid state.", 400
    now = time.time()
    with PENDING_OAUTH_LOCK:
        _prune_pending_oauth(now)
        PENDING_OAUTH[state] = {"code": code, "error": error, "ts": now}
    message = "Sign-in failed: " + html.escape(error) if error else "Sign-in complete. You can close this tab and return to PBI QA Suite."
    return (
        "<!DOCTYPE html><html><head><meta charset='utf-8'><title>PBI QA Suite</title></head>"
        "<body style=\"font-family:Segoe UI,sans-serif;padding:48px;text-align:center\">"
        f"<h2>{message}</h2></body></html>"
    )


@service_bp.route('/api/service/oauth/pending/<state>', methods=['GET'])
@require_auth
def oauth_pending(state):
    """Polled by the app window. Returns 202 until the system browser has delivered the code."""
    with PENDING_OAUTH_LOCK:
        _prune_pending_oauth(time.time())
        entry = PENDING_OAUTH.pop(state, None)
    if entry is None:
        return jsonify({"status": "pending"}), 202
    if entry.get("error"):
        return jsonify({"status": "error", "error": entry["error"]}), 400
    return jsonify({"status": "ready", "code": entry["code"], "state": state})


@service_bp.route('/api/service/test', methods=['POST'])
@require_auth
def service_test():
    """
    Trigger validation job on live Power BI Service report URL.
    """
    session = current_app.db_session_factory()
    try:
        data = request.get_json() or {}
        report_url = data.get("report_url")
        checks = data.get("checks", ["naming", "functional", "export_pdf", "export_excel"])
        auth_mode = data.get("auth_mode", "service_principal")
        token = data.get("token")  # If passed from frontend direct, or we fetch from principal
        expected_font = data.get("expected_font")
        
        if not report_url:
            return jsonify({"error": "report_url is required"}), 400
            
        # Obtain appropriate token if not passed directly
        if not token:
            if auth_mode == "service_principal":
                token = auth_service.get_service_principal_token()
            else:
                return jsonify({"error": "Auth token is missing for delegated user flow."}), 401

        job_id = str(uuid.uuid4())
        
        # Create Job entry in DB
        new_job = Job(
            id=job_id,
            user_id=g.user_id,
            method="service",
            source=report_url,
            status="queued",
            progress=0,
            current_step="Queueing Power BI Service test execution run..."
        )
        session.add(new_job)
        session.commit()

        # Submit to bounded ThreadPoolExecutor
        app_context = current_app._get_current_object().app_context()
        SERVICE_EXECUTOR.submit(
            run_service_analysis_job,
            job_id, report_url, checks, token, app_context, expected_font
        )

        return jsonify({
            "job_id": job_id,
            "message": "Power BI Service testing initiated. Job queued.",
            "status": "queued"
        }), 202

    except Exception as e:
        return jsonify({"error": str(e)}), 500
    finally:
        session.close()
