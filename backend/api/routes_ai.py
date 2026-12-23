"""Opt-in AI endpoints (Phase 4). All advisory; none of them alter stored rule results."""
import json
import os

from flask import Blueprint, current_app, g, jsonify, request

from backend.auth import require_auth
from backend.config import Config
from backend.core import ai_assistant
from backend.core.ai_assistant import AIUnavailableError
from backend.core.job_progress import load_job_debug_json
from backend.core.report_builder import ReportBuilder
from backend.models.job import Job, RuleViolation

ai_bp = Blueprint("ai", __name__, url_prefix="/api/ai")


def _debug_path(job_id, suffix):
    return os.path.join(Config.DEBUG_FOLDER, f"{job_id}_{suffix}.json")


def _load_json(path):
    if not os.path.exists(path):
        return None
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def _own_job(session, job_id):
    return session.query(Job).filter(Job.id == job_id, Job.user_id == g.user_id).first()


def _disabled_response():
    return jsonify({
        "enabled": False,
        "error": "AI features are off. Set GEMINI_API_KEY (and optionally GEMINI_MODEL) to enable them.",
    }), 409


@ai_bp.route("/status", methods=["GET"])
@require_auth
def ai_status():
    return jsonify({"enabled": ai_assistant.ai_enabled(), "model": Config.GEMINI_MODEL if ai_assistant.ai_enabled() else None})


@ai_bp.route("/jobs/<job_id>/executive-summary", methods=["GET", "POST"])
@require_auth
def executive_summary(job_id):
    """Works without AI too: returns the deterministic summary when no key is configured."""
    session = current_app.db_session_factory()
    try:
        job = _own_job(session, job_id)
        if not job:
            return jsonify({"error": "Job not found"}), 404
        if job.status != "complete":
            return jsonify({"error": f"Job is {job.status}; a summary needs a completed job."}), 409
        violations = [v.to_dict() for v in session.query(RuleViolation).filter(RuleViolation.job_id == job_id).all()]
        excluded = json.loads(job.excluded_counts_str) if job.excluded_counts_str else None
        report_json = ReportBuilder.build_json(
            job, violations, layout_str=job.layout_str, excluded_counts=excluded,
            dax_measures=load_job_debug_json(job.id, "dax_measures") or None,
        )
        return jsonify(ai_assistant.executive_summary(report_json))
    finally:
        session.close()


@ai_bp.route("/jobs/<job_id>/dax-refactor", methods=["POST"])
@require_auth
def dax_refactor(job_id):
    if not ai_assistant.ai_enabled():
        return _disabled_response()
    data = request.get_json() or {}
    measure_name = data.get("measure_name")
    if not measure_name:
        return jsonify({"error": "measure_name is required"}), 400

    session = current_app.db_session_factory()
    try:
        if not _own_job(session, job_id):
            return jsonify({"error": "Job not found"}), 404
    finally:
        session.close()

    profile = _load_json(_debug_path(job_id, "dax_profile")) or {}
    profiles = profile.get("profiles") or []
    target = next((p for p in profiles if p.get("name") == measure_name), None)
    if not target:
        return jsonify({"error": f"Measure '{measure_name}' is not in this job's DAX profile."}), 404

    schema = ai_assistant.extract_schema([p.get("expression") for p in profiles])
    measure_names = [p.get("name") for p in profiles if p.get("table") == "Measures"]
    try:
        result = ai_assistant.refactor_dax(
            measure_name, target.get("expression", ""), target.get("bottlenecks"), schema, measure_names
        )
    except AIUnavailableError as e:
        return jsonify({"error": str(e)}), 502
    return jsonify({
        "measure_name": measure_name,
        "original_dax": target.get("expression", ""),
        "deterministic_suggestion": target.get("optimized_dax"),
        "advisory": True,
        **result,
    })


@ai_bp.route("/jobs/<job_id>/m-suggestions", methods=["POST"])
@require_auth
def m_suggestions(job_id):
    if not ai_assistant.ai_enabled():
        return _disabled_response()
    session = current_app.db_session_factory()
    try:
        if not _own_job(session, job_id):
            return jsonify({"error": "Job not found"}), 404
    finally:
        session.close()

    queries = _load_json(_debug_path(job_id, "m_queries")) or {}
    if not queries:
        return jsonify({"error": "No Power Query (M) definitions were saved for this job."}), 404
    wanted = (request.get_json() or {}).get("query_name")
    names = [wanted] if wanted else list(queries)[:5]
    results = {}
    for name in names:
        if name not in queries:
            results[name] = {"error": "Query not found"}
            continue
        try:
            results[name] = {"suggestions": ai_assistant.suggest_m_query(name, queries[name])}
        except AIUnavailableError as e:
            results[name] = {"error": str(e)}
    return jsonify({"advisory": True, "queries": results})


@ai_bp.route("/jobs/<job_id>/visual-anomalies", methods=["POST"])
@require_auth
def visual_anomalies(job_id):
    """Runs the vision model over the real Playwright screenshots captured for this job."""
    if not ai_assistant.ai_enabled():
        return _disabled_response()
    session = current_app.db_session_factory()
    try:
        if not _own_job(session, job_id):
            return jsonify({"error": "Job not found"}), 404
        rows = (
            session.query(RuleViolation)
            .filter(RuleViolation.job_id == job_id, RuleViolation.screenshot_url.isnot(None))
            .all()
        )
    finally:
        session.close()

    screenshots_dir = os.path.join(Config.REPORT_FOLDER, "screenshots")
    seen = set()
    results = []
    for row in rows:
        filename = os.path.basename(row.screenshot_url or "")
        if not filename or filename in seen:
            continue
        seen.add(filename)
        path = os.path.join(screenshots_dir, filename)
        if not os.path.isfile(path):
            continue
        try:
            anomalies = ai_assistant.analyze_screenshot(path, row.page_name)
            results.append({"screenshot": filename, "page_name": row.page_name, "anomalies": anomalies})
        except AIUnavailableError as e:
            results.append({"screenshot": filename, "page_name": row.page_name, "error": str(e)})
        if len(results) >= 12:
            break

    if not results:
        return jsonify({"advisory": True, "results": [], "message": "No real screenshots were captured for this job."})
    return jsonify({"advisory": True, "results": results})
