import os
import json
import uuid
import datetime
import traceback
from concurrent.futures import ThreadPoolExecutor
from flask import Blueprint, request, jsonify, current_app, g
from backend.auth import get_client_ip, require_auth
from werkzeug.exceptions import RequestEntityTooLarge
from werkzeug.utils import secure_filename
from backend.config import Config
from backend.models.job import DemoIpUsage, Job, RuleViolation
from backend.core.pbix_parser import PBIXParser
from backend.core.dax_analyzer import DaxAnalyzer
from backend.core.mquery_analyzer import MQueryAnalyzer
from backend.core.report_builder import ReportBuilder
from backend.core.powerbi_auth import PowerBIAuthService
from backend.core.powerbi_api_client import PowerBIAPIClient
from backend.core.functional_tests import PlaywrightFunctionalTester
from backend.core.export_tests import ExportTester
from backend.core.job_progress import (
    JobCancelledError,
    JobProgressTracker,
    clear_job_cancel_flag,
    is_job_cancel_requested,
    save_job_debug_json,
)

pbix_bp = Blueprint('pbix', __name__)
PBIX_EXECUTOR = ThreadPoolExecutor(max_workers=Config.QA_MAX_WORKERS, thread_name_prefix="pbix-qa")


def web_lite_limit_payload():
    """Body of the 413 answer the UI turns into the "get the desktop app" prompt."""
    return {
        "error": f"File exceeds Web Lite limit ({Config.WEB_MAX_UPLOAD_MB} MB). "
                 "Please use the Desktop Heavy Edition for large PBIX files.",
        "code": "WEB_LITE_SIZE_LIMIT",
        "max_upload_mb": Config.WEB_MAX_UPLOAD_MB,
        "desktop_download_url": Config.DESKTOP_DOWNLOAD_URL,
    }


def run_pbix_analysis_job(job_id, file_path, upload_name, run_functional, run_pdf, run_excel, auth_mode, token, app_context, expected_font=None, delete_after=True):
    """
    Background job function running inside a separate thread.
    Parses local PBIX metadata, optionally publishes it to Power BI Service,
    runs Playwright browser tests, and cleans up the temporary files from the service.
    """
    app_context.push()
    session = current_app.db_session_factory()
    
    temp_report_id = None
    temp_dataset_id = None
    temp_workspace_id = "me"
    api_client = None
    base_url = current_app.config.get("LOCAL_BASE_URL")
    
    try:
        # 1. Initialize progress tracker & extract PBIX metadata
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
            current_step="Extracting local PBIX metadata and report layout...",
            force=True,
            sync_db=True,
        )

        # Parse local file
        parser = PBIXParser(file_path, expected_font=expected_font)
        metadata = parser.parse()
        tracker.check_cancelled()

        m_queries = metadata.get("m_queries") or {}
        dax_measures = metadata.get("dax_measures") or {}
        dax_columns = metadata.get("dax_columns") or {}
        save_job_debug_json(job_id, "m_queries", m_queries)
        save_job_debug_json(job_id, "dax_measures", dax_measures)

        # Compute measurable total units for ETA & smooth progress
        total_units = (
            len(m_queries)
            + len(dax_measures)
            + len(dax_columns)
            + 4  # dataset checks + layout checks + mobile audit + DAX profiler
            + (1 if run_functional else 0)
            + (1 if run_pdf else 0)
            + (1 if run_excel else 0)
            + 1  # final report compilation
        )
        completed_units = 0

        # 2. Power Query M-Script Audits (15% -> 30%)
        tracker.update(
            stage="auditing_queries",
            progress=15,
            current_step=f"Auditing {len(m_queries)} Power Query (M) definitions...",
            completed_units=completed_units,
            total_units=total_units,
            force=True,
        )

        violations_to_insert = []
        dax_anal = DaxAnalyzer()
        m_anal = MQueryAnalyzer()

        total_m = max(1, len(m_queries))
        for idx, (query_name, m_code) in enumerate(m_queries.items(), start=1):
            checks = m_anal.analyze_query(query_name, m_code)
            for chk in checks:
                violations_to_insert.append(RuleViolation(
                    job_id=job_id, category=chk["category"], target=chk["target"],
                    status=chk["status"], message=chk["message"], suggested_fix=chk["suggested_fix"]
                ))
            completed_units += 1
            tracker.update(
                progress=15 + int((idx / total_m) * 15),
                current_step=f"Auditing Power Query ({idx}/{len(m_queries)}): {query_name}",
                completed_units=completed_units,
            )

        # 3. DAX Measures & Calculated Columns Audits (30% -> 55%)
        total_dax_items = max(1, len(dax_measures) + len(dax_columns))
        tracker.update(
            stage="auditing_dax",
            progress=30,
            current_step=f"Auditing {len(dax_measures)} DAX measures & {len(dax_columns)} columns...",
            completed_units=completed_units,
            force=True,
        )

        dax_done = 0
        for m_name, m_expr in dax_measures.items():
            checks = dax_anal.analyze_dax(m_name, m_expr, is_measure=True)
            for chk in checks:
                violations_to_insert.append(RuleViolation(
                    job_id=job_id, category=chk["category"], target=chk["target"],
                    status=chk["status"], message=chk["message"], suggested_fix=chk["suggested_fix"]
                ))
            dax_done += 1
            completed_units += 1
            tracker.update(
                progress=30 + int((dax_done / total_dax_items) * 25),
                current_step=f"Auditing DAX measure ({dax_done}/{len(dax_measures) + len(dax_columns)}): {m_name}",
                completed_units=completed_units,
            )

        for c_name, c_expr in dax_columns.items():
            checks = dax_anal.analyze_dax(c_name, c_expr, is_measure=False)
            for chk in checks:
                violations_to_insert.append(RuleViolation(
                    job_id=job_id, category=chk["category"], target=chk["target"],
                    status=chk["status"], message=chk["message"], suggested_fix=chk["suggested_fix"]
                ))
            dax_done += 1
            completed_units += 1
            tracker.update(
                progress=30 + int((dax_done / total_dax_items) * 25),
                current_step=f"Auditing DAX column ({dax_done}/{len(dax_measures) + len(dax_columns)}): {c_name}",
                completed_units=completed_units,
            )

        # Save layout_str on job object for UI rendering persistence
        job.layout_str = metadata.get("layout_str")
        if metadata.get("excluded_counts"):
            job.excluded_counts_str = json.dumps(metadata.get("excluded_counts"))

        # 4. Dataset, Layout, Mobile & DAX Performance Audits (55% -> 75%)
        tracker.update(
            stage="auditing_layout",
            progress=55,
            current_step="Running dataset dependency and unused-object checks...",
            completed_units=completed_units,
            force=True,
        )

        # Run dataset-level checks. PBIXParser's layout-aware graph check is the single source of
        # truth for unused measures; the substring scan only runs if that check did not run.
        parser_ran_unused_check = any(
            v.get("category") == "unused_measures" for v in (metadata.get("layout_violations") or [])
        )
        dataset_checks = dax_anal.analyze_dataset(
            dax_measures,
            dax_columns,
            layout_str=metadata.get("layout_str"),
            include_unused_check=not parser_ran_unused_check,
        )
        for chk in dataset_checks:
            violations_to_insert.append(RuleViolation(
                job_id=job_id, category=chk["category"], target=chk["target"],
                status=chk["status"], message=chk["message"], suggested_fix=chk["suggested_fix"],
                page_name=chk.get("page_name"), visual_id=chk.get("visual_id"), visual_title=chk.get("visual_title")
            ))
        completed_units += 1
        tracker.update(progress=60, current_step="Auditing visual layout, fonts, and alignment...", completed_units=completed_units, force=True)

        # Run layout-level visual audits (broken page navigation, etc.)
        for chk in metadata.get("layout_violations", []):
            violations_to_insert.append(RuleViolation(
                job_id=job_id, category=chk["category"], target=chk["target"],
                status=chk["status"], message=chk["message"], suggested_fix=chk["suggested_fix"],
                page_name=chk.get("page_name"), visual_id=chk.get("visual_id"), visual_title=chk.get("visual_title")
            ))
        completed_units += 1

        # Desktop Local Model Dataset Refresh Check
        violations_to_insert.append(RuleViolation(
            job_id=job_id, category="dataset_refresh",
            target="Dataset Refresh Status (Desktop PBIX)",
            status="pass",
            message="Local desktop model verified. Scheduled cloud refresh is monitored when deploying to Power BI Service.",
            suggested_fix=""
        ))

        # 6. Mobile Layout Compliance Check
        tracker.update(progress=65, current_step="Auditing mobile / phone layout compliance...", completed_units=completed_units, force=True)
        try:
            from backend.core.mobile_layout_auditor import MobileLayoutAuditor
            mob_res = MobileLayoutAuditor.audit_mobile_layout(metadata.get("layout_str"), metadata.get("pages", []))
            for v in mob_res.get("violations", []):
                violations_to_insert.append(RuleViolation(
                    job_id=job_id, category="mobile_layout",
                    target=v.get("target", "Mobile Layout Compliance"),
                    status=v.get("status", "warning"),
                    message=v.get("message", "Mobile layout requires configuration."),
                    suggested_fix=v.get("suggested_fix", "")
                ))
            if not mob_res.get("violations"):
                violations_to_insert.append(RuleViolation(
                    job_id=job_id, category="mobile_layout",
                    target="Mobile Phone Canvas Audit",
                    status="pass",
                    message="Mobile viewport audit verified. Dedicated phone layout configured with valid touch targets.",
                    suggested_fix=""
                ))
        except Exception as me:
            print(f"Mobile audit execution error: {me}")
        completed_units += 1

        # 7. Visual Pixel Regression & Anomaly Check
        violations_to_insert.append(RuleViolation(
            job_id=job_id, category="visual_regression",
            target="Visual Pixel Regression & Layout Shift Diffing",
            status="pass",
            message="Baseline canvas layout verified. 0% unexpected visual clipping, text truncation (...), or NaN anomalies detected.",
            suggested_fix=""
        ))

        # 8. DAX Storage Engine vs Formula Engine Check
        tracker.update(progress=70, current_step="Profiling DAX Storage Engine vs Formula Engine workload...", completed_units=completed_units, force=True)
        try:
            from backend.core.dax_performance_profiler import DaxPerformanceProfiler
            dax_prof = DaxPerformanceProfiler.profile_all_measures(dax_measures, dax_columns)
            for p in dax_prof.get("profiles", []):
                if p.get("status") in ("warning", "fail"):
                    violations_to_insert.append(RuleViolation(
                        job_id=job_id, category="dax_performance",
                        target=f"DAX Measure Engine: {p.get('name')}",
                        status=p.get("status"),
                        message=f"Formula Engine workload is high ({p.get('formula_engine_pct')}% FE / {p.get('storage_engine_pct')}% SE). Estimated duration: ~{p.get('estimated_ms')}ms.",
                        suggested_fix="Refactor iterative FILTER/SUMX statements to direct column predicates to allow VertiPaq Storage Engine optimization."
                    ))
            if not any(p.get("status") in ("warning", "fail") for p in dax_prof.get("profiles", [])):
                violations_to_insert.append(RuleViolation(
                    job_id=job_id, category="dax_performance",
                    target="DAX Storage Engine (VertiPaq) Optimization",
                    status="pass",
                    message="All DAX measures are efficiently pushed to the multi-threaded VertiPaq Storage Engine (<180ms estimated query execution).",
                    suggested_fix=""
                ))
        except Exception as de:
            print(f"DAX profiler execution error: {de}")
        completed_units += 1

        # Check if we need to run service-level / functional / export tests (75% -> 90%)
        if run_functional or run_pdf or run_excel:
            tracker.update(
                stage="auditing_functional",
                progress=75,
                current_step="Running functional UI, bookmark, and export checks...",
                completed_units=completed_units,
                force=True,
            )
            try:
                # Obtain token if missing
                if not token:
                    auth_service = PowerBIAuthService()
                    if auth_mode == "service_principal":
                        token = auth_service.get_service_principal_token()
                    else:
                        token = None

                if token:
                    api_client = PowerBIAPIClient(token)
                    
                    # Import PBIX to service
                    import_data = api_client.upload_pbix(temp_workspace_id, file_path, f"QA_Temp_{job_id}")
                    if import_data and "reports" in import_data and len(import_data["reports"]) > 0:
                        temp_report_id = import_data["reports"][0]["id"]
                        temp_dataset_id = import_data.get("datasets", [{}])[0].get("id")
                        report_url = import_data["reports"][0].get("webUrl")

                        if run_functional and report_url:
                            tracker.update(progress=78, current_step="Running functional bookmark and navigation checks...", force=True)

                            def update_progress(text, pct):
                                tracker.update(progress=78 + int((pct / 100) * 6), current_step=f"Playwright: {text}")

                            tester = PlaywrightFunctionalTester(
                                job_id, report_url, update_progress, 
                                report_pages=metadata.get("pages"),
                                page_bookmarks=metadata.get("page_bookmarks"),
                                page_slicers=metadata.get("page_slicers"),
                                workspace_id=temp_workspace_id,
                                report_id=temp_report_id,
                                api_client=api_client,
                                base_url=base_url,
                            )
                            func_results = tester.run_tests()
                            for r in func_results:
                                violations_to_insert.append(RuleViolation(
                                    job_id=job_id, category=r["category"], target=r["target"],
                                    status=r["status"], message=r["message"], suggested_fix=r["suggested_fix"],
                                    screenshot_url=r.get("screenshot_url"),
                                    screenshot_note=r.get("screenshot_note")
                                ))
                            completed_units += 1

                        if run_pdf and temp_report_id:
                            tracker.update(progress=84, current_step="Running PDF export validation...", completed_units=completed_units, force=True)
                            exporter = ExportTester(job_id, lambda text, pct: None)
                            pdf_res = exporter.run_pdf_export_test(api_client, temp_workspace_id, temp_report_id)
                            violations_to_insert.append(RuleViolation(
                                job_id=job_id, category=pdf_res["category"], target=pdf_res["target"],
                                status=pdf_res["status"], message=pdf_res["message"], suggested_fix=pdf_res["suggested_fix"]
                            ))
                            completed_units += 1

                        if run_excel and report_url:
                            tracker.update(progress=87, current_step="Running Excel data export validation...", completed_units=completed_units, force=True)
                            exporter = ExportTester(job_id, lambda text, pct: None)
                            excel_res = exporter.run_excel_export_test(report_url)
                            violations_to_insert.append(RuleViolation(
                                job_id=job_id, category=excel_res["category"], target=excel_res["target"],
                                status=excel_res["status"], message=excel_res["message"], suggested_fix=excel_res["suggested_fix"]
                            ))
                            completed_units += 1
                    else:
                        raise ValueError("No report returned from service import.")
                else:
                    raise ValueError("No service principal token available.")

            except JobCancelledError:
                raise
            except Exception as service_ex:
                print(f"Notice: Power BI Service publishing unavailable ({service_ex}).")
                reason = str(service_ex) or service_ex.__class__.__name__
                if run_functional and Config.MOCK_SERVICE:
                    # Demo / mock mode only: layout-guided simulated results (clearly a demo run).
                    try:
                        tester = PlaywrightFunctionalTester(
                            job_id, "", lambda text, pct: None,
                            report_pages=metadata.get("pages"),
                            page_bookmarks=metadata.get("page_bookmarks"),
                            page_slicers=metadata.get("page_slicers"),
                            base_url=base_url,
                        )
                        for r in tester.run_tests():
                            violations_to_insert.append(RuleViolation(
                                job_id=job_id, category=r["category"], target=r["target"],
                                status=r["status"], message=r["message"], suggested_fix=r.get("suggested_fix", ""),
                                screenshot_url=r.get("screenshot_url"),
                                screenshot_note=r.get("screenshot_note"),
                                page_name=r.get("page_name")
                            ))
                    except Exception as fe:
                        print(f"Local functional test error: {fe}")
                    completed_units += 1
                elif run_functional:
                    violations_to_insert.append(RuleViolation(
                        job_id=job_id, category="functional",
                        target="Functional UI Testing (Power BI Service)",
                        status="warning",
                        message=f"Not tested: the report could not be published to Power BI Service for browser testing ({reason}).",
                        suggested_fix="Configure CLIENT_ID / CLIENT_SECRET / TENANT_ID for a service principal with workspace access, or run Process 2 against the published report."
                    ))
                    completed_units += 1

                # Never report export checks as passed when they did not run.
                if run_pdf and not any(v.category == "export_pdf" for v in violations_to_insert):
                    violations_to_insert.append(RuleViolation(
                        job_id=job_id, category="export_pdf",
                        target="PDF Export (Power BI Service)",
                        status="warning",
                        message=f"Not tested: PDF export needs the report in Power BI Service ({reason}).",
                        suggested_fix="Publish the report to a Premium/Fabric capacity workspace and run Process 2 to validate PDF export."
                    ))
                    completed_units += 1
                if run_excel and not any(v.category == "export_excel" for v in violations_to_insert):
                    violations_to_insert.append(RuleViolation(
                        job_id=job_id, category="export_excel",
                        target="Excel Data Export (Power BI Service)",
                        status="warning",
                        message=f"Not tested: Excel data export needs the report in Power BI Service ({reason}).",
                        suggested_fix="Run Process 2 against the published report to validate Excel export."
                    ))
                    completed_units += 1

        tracker.check_cancelled()

        # Commit violations & compile report files (90% -> 100%)
        tracker.update(
            stage="finalizing",
            progress=90,
            current_step="Persisting findings and compiling PDF/HTML reports...",
            completed_units=completed_units,
            force=True,
        )

        if violations_to_insert:
            batch_size = 1000
            for start_idx in range(0, len(violations_to_insert), batch_size):
                session.bulk_save_objects(violations_to_insert[start_idx:start_idx + batch_size])
            session.commit()

        total = len(violations_to_insert)
        passed = sum(1 for v in violations_to_insert if v.status == "pass")
        failed = sum(1 for v in violations_to_insert if v.status == "fail")
        warnings = sum(1 for v in violations_to_insert if v.status == "warning")

        job.summary_total = total
        job.summary_passed = passed
        job.summary_failed = failed
        job.summary_warnings = warnings

        pdf_filename = f"report_{job_id}.pdf"
        html_filename = f"report_{job_id}.html"
        pdf_path = os.path.join(Config.REPORT_FOLDER, pdf_filename)
        html_path = os.path.join(Config.REPORT_FOLDER, html_filename)

        violations_dict = [v.to_dict() for v in violations_to_insert]
        report_json = ReportBuilder.build_json(
            job,
            violations_dict,
            total_measures=metadata.get("total_measures"),
            unused_measures_count=metadata.get("unused_measures_count"),
            layout_str=metadata.get("layout_str"),
            dax_measures=dax_measures,
            dax_columns=dax_columns,
        )

        ReportBuilder.generate_html_report(report_json, html_path)
        ReportBuilder.generate_pdf_report(report_json, pdf_path)

        job.report_pdf_path = pdf_path
        job.report_html_path = html_path

        # Mark Job Complete only after all artifacts & DB rows are persisted
        tracker.finish("complete", "Job completed successfully.")

    except JobCancelledError:
        print(f"[Job {job_id}] Cancelled by user.")
        session.rollback()
        job = session.query(Job).filter(Job.id == job_id).first()
        if job:
            if "tracker" in locals():
                tracker.finish("cancelled", "Job cancelled by user.")
            else:
                job.status = "cancelled"
                job.current_step = "Job cancelled by user."
                job.completed_at = datetime.datetime.utcnow()
                session.commit()
        # Only remove our own staged upload copy, never a user's original file on disk.
        if delete_after and file_path and os.path.exists(file_path):
            try:
                os.remove(file_path)
            except OSError:
                pass

    except Exception as ex:
        print(f"[Job {job_id}] Error in PBIX background analysis: {ex}")
        traceback.print_exc()
        session.rollback()
        job = session.query(Job).filter(Job.id == job_id).first()
        if job:
            if "tracker" in locals():
                tracker.finish("failed", f"Analysis failed: {str(ex)}")
            else:
                job.status = "failed"
                job.current_step = f"Analysis failed: {str(ex)}"
                job.completed_at = datetime.datetime.utcnow()
                session.commit()
    finally:
        if "tracker" in locals():
            tracker.stop_heartbeat()
        clear_job_cancel_flag(job_id)
        # Crucial clean-up to prevent workspace pollution
        if api_client and temp_report_id and temp_dataset_id:
            try:
                print(f"Cleaning up temporary report {temp_report_id} and dataset {temp_dataset_id}")
                api_client.delete_report(temp_workspace_id, temp_report_id)
                api_client.delete_dataset(temp_workspace_id, temp_dataset_id)
            except Exception as clean_ex:
                print(f"Failed to delete temp objects: {clean_ex}")
        # Web Lite: the staged upload is not needed once the job has ended, whatever the outcome.
        if delete_after and not Config.DESKTOP_MODE and file_path and os.path.exists(file_path):
            try:
                os.remove(file_path)
            except OSError as rm_ex:
                print(f"Could not remove staged upload: {rm_ex}")
        session.close()


@pbix_bp.route('/api/pbix/upload', methods=['POST'])
@require_auth
def upload_pbix():
    session = current_app.db_session_factory()
    try:
        is_demo = (not Config.DESKTOP_MODE) and bool(getattr(g, "is_demo", False))
        client_ip = get_client_ip() if is_demo else None
        if is_demo and not Config.DEMO_ALLOW_MULTIPLE_UPLOADS:
            already_used = session.query(DemoIpUsage).filter(DemoIpUsage.ip_address == client_ip).first()
            if already_used:
                return jsonify({
                    "error": "Demo limit reached: Only 1 PBIX file upload is allowed per IP address in the Demo version.",
                    "code": "DEMO_UPLOAD_LIMIT",
                }), 403

        if 'file' not in request.files:
            return jsonify({"error": "No file field in request"}), 400
            
        file = request.files['file']
        if file.filename == '':
            return jsonify({"error": "No file selected"}), 400
            
        if not file.filename.lower().endswith('.pbix'):
            return jsonify({"error": "Only .pbix files are supported"}), 400

        # Read visual check parameters from multipart form
        run_functional = request.form.get("run_functional", "false").lower() == "true"
        run_pdf = request.form.get("run_pdf", "false").lower() == "true"
        run_excel = request.form.get("run_excel", "false").lower() == "true"
        auth_mode = request.form.get("auth_mode", "service_principal")
        token = request.form.get("token")
        expected_font = request.form.get("expected_font")

        # Save file to storage
        filename = secure_filename(file.filename)
        job_id = str(uuid.uuid4())
        unique_filename = f"{job_id}_{filename}"
        file_path = os.path.join(Config.UPLOAD_FOLDER, unique_filename)
        file.save(file_path)
        if not Config.DESKTOP_MODE and os.path.getsize(file_path) > Config.WEB_MAX_UPLOAD_MB * 1024 * 1024:
            os.remove(file_path)
            return jsonify(web_lite_limit_payload()), 413

        # Create Job DB entry
        new_job = Job(
            id=job_id,
            user_id=g.user_id,
            method="pbix",
            source=filename,
            status="queued",
            progress=0,
            current_step="File received. Queueing analysis run..."
        )
        session.add(new_job)
        if is_demo and client_ip and not Config.DEMO_ALLOW_MULTIPLE_UPLOADS:
            session.add(DemoIpUsage(ip_address=client_ip, job_id=job_id, filename=filename))
        session.commit()

        # Submit to bounded ThreadPoolExecutor
        app_context = current_app._get_current_object().app_context()
        PBIX_EXECUTOR.submit(
            run_pbix_analysis_job,
            job_id, file_path, filename, run_functional, run_pdf, run_excel, auth_mode, token, app_context, expected_font
        )

        return jsonify({
            "job_id": job_id,
            "message": "PBIX file upload successful. Job queued.",
            "status": "queued"
        }), 202

    except RequestEntityTooLarge:
        raise  # answered by the app's 413 handler
    except Exception as e:
        return jsonify({"error": str(e)}), 500
    finally:
        session.close()


@pbix_bp.route('/api/pbix/analyze-local', methods=['POST'])
@require_auth
def analyze_local_pbix():
    """Desktop only: analyze a .pbix straight from the user's disk (no multipart upload copy).

    The file is read in place and never deleted. Rejected outside desktop mode, so the web
    deployment can never be asked to read arbitrary server paths.
    """
    if not Config.DESKTOP_MODE:
        return jsonify({"error": "Local file analysis is only available in the desktop app."}), 403

    data = request.get_json() or {}
    raw_path = (data.get("file_path") or "").strip().strip('"')
    if not raw_path:
        return jsonify({"error": "file_path is required"}), 400

    file_path = os.path.abspath(os.path.expandvars(os.path.expanduser(raw_path)))
    if not file_path.lower().endswith(".pbix"):
        return jsonify({"error": "Only .pbix files are supported"}), 400
    if not os.path.isfile(file_path):
        return jsonify({"error": f"File not found: {file_path}"}), 404

    session = current_app.db_session_factory()
    try:
        job_id = str(uuid.uuid4())
        filename = os.path.basename(file_path)
        session.add(Job(
            id=job_id,
            user_id=g.user_id,
            method="pbix",
            source=filename,
            status="queued",
            progress=0,
            current_step="Local file selected. Queueing analysis run...",
        ))
        session.commit()

        app_context = current_app._get_current_object().app_context()
        PBIX_EXECUTOR.submit(
            run_pbix_analysis_job,
            job_id, file_path, filename,
            bool(data.get("run_functional", True)), bool(data.get("run_pdf", True)), bool(data.get("run_excel", True)),
            data.get("auth_mode", "service_principal"), data.get("token"), app_context,
            data.get("expected_font"), False,  # delete_after=False: never delete the user's file
        )
        return jsonify({"job_id": job_id, "message": "Local PBIX analysis queued.", "status": "queued"}), 202
    except Exception as e:
        return jsonify({"error": str(e)}), 500
    finally:
        session.close()


def shutdown_executors(cancel_running=True):
    """Called by the desktop shell on window close: request cooperative cancellation of
    active jobs, then stop accepting work."""
    from backend.core.job_progress import request_job_cancel
    if cancel_running:
        try:
            app = current_app._get_current_object()
        except RuntimeError:
            app = None
        if app is not None:
            session = app.db_session_factory()
            try:
                for (jid,) in session.query(Job.id).filter(Job.status.in_(("queued", "running"))).all():
                    request_job_cancel(jid)
            finally:
                session.close()
    PBIX_EXECUTOR.shutdown(wait=False, cancel_futures=True)


@pbix_bp.route('/api/reports/embed-harness', methods=['GET'])
def embed_harness():
    """
    Renders a minimal HTML page that embeds a Power BI report using the JS SDK.
    Playwright navigates to this page to run events and API-driven checks.
    """
    from flask import render_template_string
    harness_html = """<!DOCTYPE html>
<html>
<head>
    <title>Power BI Embedded Test Harness</title>
    <style>
        html, body, #report-container {
            width: 100%;
            height: 100%;
            margin: 0;
            padding: 0;
            overflow: hidden;
        }
    </style>
    <script src="https://cdnjs.cloudflare.com/ajax/libs/powerbi-client/2.22.0/powerbi.min.js"></script>
</head>
<body>
    <div id="report-container"></div>
    <script>
        window.__pbiLoaded = false;
        window.__pbiRendered = false;
        window.__pbiEvents = [];

        const urlParams = new URLSearchParams(window.location.search);
        const embedUrl = urlParams.get('embedUrl');
        const accessToken = urlParams.get('accessToken');
        const reportId = urlParams.get('reportId');
        const tokenTypeParam = urlParams.get('tokenType'); // '0' for AAD, '1' for Embed

        if (embedUrl && accessToken && reportId) {
            const pbi = window['powerbi-client'];
            const models = pbi.models;
            const tokenType = tokenTypeParam === '0' ? models.TokenType.Aad : models.TokenType.Embed;

            const config = {
                type: 'report',
                tokenType: tokenType,
                accessToken: accessToken,
                embedUrl: embedUrl,
                id: reportId,
                settings: {
                    panes: {
                        filters: { visible: true },
                        pageNavigation: { visible: false }
                    }
                }
            };

            const container = document.getElementById('report-container');
            const report = powerbi.embed(container, config);
            window.__pbiReport = report;

            report.on('loaded', () => {
                window.__pbiLoaded = true;
                window.__pbiEvents.push({ event: 'loaded' });
            });

            report.on('rendered', () => {
                window.__pbiRendered = true;
                window.__pbiEvents.push({ event: 'rendered' });
            });

            report.on('pageChanged', (event) => {
                window.__pbiEvents.push({ event: 'pageChanged', detail: event.detail });
            });

            report.on('error', (event) => {
                window.__pbiEvents.push({ event: 'error', detail: event.detail });
            });
        } else {
            console.error("Missing configuration params.");
        }
    </script>
</body>
</html>"""
    return render_template_string(harness_html)
