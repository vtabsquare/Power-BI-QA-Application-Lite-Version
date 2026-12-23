import io
import os
import json
import time
import datetime
import pandas as pd
from flask import Blueprint, jsonify, send_file, send_from_directory, request, current_app, g
from backend.auth import require_auth
from backend.models.job import Job, RuleViolation
from backend.config import Config
from backend.core.report_builder import ReportBuilder
from backend.core.job_progress import (
    STAGE_LABELS,
    STALL_THRESHOLD_SECONDS,
    load_job_debug_json,
    read_job_progress_meta,
    request_job_cancel,
)

jobs_bp = Blueprint('jobs', __name__)

def get_db_session():
    # Retrieve the thread-local database session initialized in app.py
    return current_app.db_session_factory()

@jobs_bp.route('/api/jobs', methods=['GET'])
@require_auth
def list_jobs():
    session = get_db_session()
    try:
        method = request.args.get('method')
        status = request.args.get('status')
        
        if Config.DESKTOP_MODE:
            from backend.core.supabase_sync import claim_local_jobs
            claim_local_jobs(session, g.user_id)

        query = session.query(Job).filter(Job.user_id == g.user_id)
        if method:
            query = query.filter(Job.method == method)
        if status:
            query = query.filter(Job.status == status)
            
        # Order by started_at descending
        jobs = query.order_by(Job.started_at.desc()).all()
        return jsonify([j.to_dict() for j in jobs])
    except Exception as e:
        return jsonify({"error": str(e)}), 500
    finally:
        session.close()

@jobs_bp.route('/api/jobs/<job_id>/status', methods=['GET'])
@require_auth
def get_job_status(job_id):
    session = get_db_session()
    try:
        job = session.query(Job).filter(Job.id == job_id, Job.user_id == g.user_id).first()
        if not job:
            return jsonify({"error": "Job not found"}), 404

        meta = read_job_progress_meta(job_id) or {}
        now_epoch = time.time()
        started_epoch = job.started_at.replace(tzinfo=datetime.timezone.utc).timestamp() if job.started_at else now_epoch

        if job.status in ("complete", "failed", "cancelled"):
            elapsed_seconds = (
                max(0, int(round((job.completed_at - job.started_at).total_seconds())))
                if (job.completed_at and job.started_at)
                else (meta.get("elapsed_seconds") or 0)
            )
            seconds_since_update = 0
            is_stalled = False
        else:
            elapsed_seconds = max(0, int(round(now_epoch - started_epoch))) if job.started_at else (meta.get("elapsed_seconds") or 0)
            updated_epoch = meta.get("updated_epoch") or started_epoch
            seconds_since_update = max(0, int(round(now_epoch - updated_epoch)))
            is_stalled = job.status == "running" and seconds_since_update > STALL_THRESHOLD_SECONDS

        stage = meta.get("stage") or job.status
        progress = max(int(job.progress or 0), int(meta.get("progress") or 0))
        if job.status == "complete":
            progress = 100
            stage = "complete"
        elif job.status in ("failed", "cancelled"):
            stage = job.status

        eta_seconds = meta.get("eta_seconds")
        eta_status = meta.get("eta_status") or ("complete" if job.status == "complete" else "calculating")
        if job.status == "complete":
            eta_seconds = 0
            eta_status = "complete"
        elif job.status in ("failed", "cancelled"):
            eta_seconds = None
            eta_status = job.status
        elif is_stalled:
            eta_seconds = None
            eta_status = "stalled"
        elif job.status == "running":
            if eta_seconds is not None:
                # Adjust stored ETA by time elapsed since the last backend checkpoint, never 0 while running
                updated_epoch = meta.get("updated_epoch") or started_epoch
                since_checkpoint = max(0, int(round(now_epoch - updated_epoch)))
                eta_seconds = max(1, int(eta_seconds) - since_checkpoint)
                eta_status = "estimated"
            elif progress > 0 and elapsed_seconds > 0:
                eta_seconds = max(1, int(round(elapsed_seconds * (100 - progress) / progress)))
                eta_status = "estimated"

        return jsonify({
            "job_id": job.id,
            "status": job.status,
            "stage": stage,
            "stage_label": STAGE_LABELS.get(stage, stage.replace("_", " ").title()),
            "progress": progress,
            "current_step": meta.get("current_step") or job.current_step,
            "started_at": job.started_at.isoformat() if job.started_at else None,
            "updated_at": meta.get("updated_at"),
            "completed_at": job.completed_at.isoformat() if job.completed_at else None,
            "elapsed_seconds": elapsed_seconds or 0,
            "eta_seconds": eta_seconds,
            "eta_status": eta_status,
            "completed_units": meta.get("completed_units", 0),
            "total_units": meta.get("total_units", 0),
            "is_stalled": is_stalled,
            "seconds_since_update": seconds_since_update,
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500
    finally:
        session.close()


@jobs_bp.route('/api/jobs/<job_id>/cancel', methods=['POST'])
@require_auth
def cancel_job(job_id):
    session = get_db_session()
    try:
        job = session.query(Job).filter(Job.id == job_id, Job.user_id == g.user_id).first()
        if not job:
            return jsonify({"error": "Job not found"}), 404
        if job.status in ("complete", "failed", "cancelled"):
            return jsonify({"job_id": job.id, "status": job.status, "message": f"Job is already {job.status}."})

        request_job_cancel(job_id)
        if job.status == "queued":
            job.status = "cancelled"
            job.current_step = "Job cancelled before execution."
            job.completed_at = datetime.datetime.utcnow()
            session.commit()

        return jsonify({"job_id": job.id, "status": job.status, "message": "Cancellation requested."})
    except Exception as e:
        return jsonify({"error": str(e)}), 500
    finally:
        session.close()

@jobs_bp.route('/api/jobs/<job_id>/result', methods=['GET'])
@require_auth
def get_job_result(job_id):
    session = get_db_session()
    try:
        job = session.query(Job).filter(Job.id == job_id, Job.user_id == g.user_id).first()
        if not job:
            return jsonify({"error": "Job not found"}), 404
            
        violations = session.query(RuleViolation).filter(RuleViolation.job_id == job_id).all()
        
        # Build standard output using ReportBuilder
        violations_data = [v.to_dict() for v in violations]
        excluded_counts = json.loads(job.excluded_counts_str) if getattr(job, 'excluded_counts_str', None) else None
        # Measure definitions saved at analysis time let the sheet view resolve indirect measures
        # for historical jobs too; older jobs fall back to the cached DAX profile inside build_json.
        dax_measures = load_job_debug_json(job.id, "dax_measures") or None
        report_json = ReportBuilder.build_json(
            job, violations_data, layout_str=job.layout_str, excluded_counts=excluded_counts, dax_measures=dax_measures
        )
        
        return jsonify(report_json)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
    finally:
        session.close()

def _rebuild_pdf(session, job):
    """Recreate a missing PDF from the stored findings.

    Needed after a cloud restart (container disks are temporary), after a storage purge, and for
    jobs that were run in the other edition.
    """
    violations = session.query(RuleViolation).filter(RuleViolation.job_id == job.id).all()
    report_json = ReportBuilder.build_json(
        job, [v.to_dict() for v in violations], layout_str=job.layout_str,
        excluded_counts=json.loads(job.excluded_counts_str) if job.excluded_counts_str else None,
        dax_measures=load_job_debug_json(job.id, "dax_measures") or None,
    )
    pdf_path = os.path.join(Config.REPORT_FOLDER, f"report_{job.id}.pdf")
    ReportBuilder.generate_pdf_report(report_json, pdf_path)
    job.report_pdf_path = pdf_path
    session.commit()


def _qa_export_filename(input_target, job_id, ext):
    raw = os.path.basename(str(input_target or "")).strip()
    if raw.lower().endswith(".pbix"):
        raw = raw[:-5]
    safe = "".join("_" if c in '<>:"/\\|?*' else c for c in raw).strip()
    return f"{safe}_QA_Testing.{ext}" if safe else f"PBI_QA_Report_{job_id}.{ext}"


@jobs_bp.route('/api/jobs/<job_id>/report.pdf', methods=['GET'])
@jobs_bp.route('/api/reports/<job_id>/pdf', methods=['GET'])
@require_auth
def download_pdf(job_id):
    if not Config.DESKTOP_MODE and getattr(g, "is_demo", False):
        return jsonify({
            "error": "PDF export is locked in the Demo version. Contact sales for full access.",
            "code": "DEMO_LOCKED",
        }), 403
    session = get_db_session()
    try:
        job = session.query(Job).filter(Job.id == job_id, Job.user_id == g.user_id).first()
        if job and job.status == "complete" and not (job.report_pdf_path and os.path.exists(job.report_pdf_path)):
            _rebuild_pdf(session, job)
        if not job or not job.report_pdf_path or not os.path.exists(job.report_pdf_path):
            return jsonify({"error": "PDF report not found. Verify if the job finished successfully."}), 404
            
        return send_file(
            job.report_pdf_path,
            mimetype='application/pdf',
            as_attachment=True,
            download_name=_qa_export_filename(job.source, job_id, "pdf")
        )
    except Exception as e:
        return jsonify({"error": str(e)}), 500
    finally:
        session.close()

@jobs_bp.route('/api/reports/<job_id>/excel', methods=['GET'])
@require_auth
def download_excel(job_id):
    if not Config.DESKTOP_MODE and getattr(g, "is_demo", False):
        return jsonify({
            "error": "Excel export is locked in the Demo version. Contact sales for full access.",
            "code": "DEMO_LOCKED",
        }), 403
    session = get_db_session()
    try:
        job = session.query(Job).filter(Job.id == job_id, Job.user_id == g.user_id).first()
        if not job:
            return jsonify({"error": "Job not found"}), 404

        violations = session.query(RuleViolation).filter(RuleViolation.job_id == job_id).all()
        summary_df = pd.DataFrame([{
            "Job ID": job.id,
            "Method": job.method,
            "Source": job.source,
            "Status": job.status,
            "Total Checks": job.summary_total,
            "Passed": job.summary_passed,
            "Warnings": job.summary_warnings,
            "Failed": job.summary_failed,
            "Started At": job.started_at.isoformat() if job.started_at else "",
            "Completed At": job.completed_at.isoformat() if job.completed_at else ""
        }])
        findings_rows = [{
            "Category": v.category,
            "Page": v.page_name or "",
            "Target": v.target,
            "Status": v.status,
            "Message": v.message,
            "Suggested Fix": v.suggested_fix or ""
        } for v in violations]
        findings_df = pd.DataFrame(findings_rows or [{"Category": "", "Page": "", "Target": "", "Status": "", "Message": "No findings recorded.", "Suggested Fix": ""}])

        export_xlsx_name = _qa_export_filename(job.source, job_id, "xlsx")
        output = io.BytesIO()
        with pd.ExcelWriter(output, engine="openpyxl") as writer:
            writer.book.properties.title = export_xlsx_name.rsplit(".", 1)[0]
            writer.book.properties.creator = "VTAB Square"
            summary_df.to_excel(writer, sheet_name="Summary", index=False)
            findings_df.to_excel(writer, sheet_name="Findings", index=False)
        output.seek(0)

        return send_file(
            output,
            mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            as_attachment=True,
            download_name=export_xlsx_name
        )
    except Exception as e:
        return jsonify({"error": str(e)}), 500
    finally:
        session.close()

@jobs_bp.route('/api/reports/screenshots/<filename>', methods=['GET'])
@require_auth
def get_screenshot(filename):
    screenshots_dir = os.path.join(Config.REPORT_FOLDER, "screenshots")
    return send_from_directory(screenshots_dir, filename, mimetype='image/png')


@jobs_bp.route('/api/sync/pending', methods=['POST'])
@require_auth
def sync_pending():
    """Push this user's finished jobs to Supabase and fetch the ones run in the other edition
    (PostgREST + RLS, user JWT). Safe to call repeatedly; a no-op when sync is disabled, offline, or in local single-user mode."""
    if getattr(g, "is_demo", False):
        return jsonify({"enabled": False, "synced": 0, "failed": 0, "pulled": 0})
    from backend.core.supabase_sync import sync_user_jobs
    try:
        result = sync_user_jobs(
            current_app.db_session_factory, g.user_id, getattr(g, "access_token", None)
        )
        return jsonify(result)
    except Exception as e:
        return jsonify({"enabled": True, "synced": 0, "failed": 0, "error": str(e)}), 500
