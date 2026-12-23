"""Tests for the desktop-migration changes (phases 1-4)."""
import datetime
import io
import os
import time
import uuid
from types import SimpleNamespace

import openpyxl
import pytest

from backend.config import Config


@pytest.fixture()
def app():
    from backend.app import create_app
    application = create_app()
    # Supabase not configured -> single local user (the desktop dev identity)
    application.config.update(SUPABASE_URL="", SUPABASE_ANON_KEY="", TESTING=True)
    return application


@pytest.fixture()
def client(app):
    return app.test_client()


def _add_job(app, status="complete", user_id="00000000-0000-0000-0000-000000000000", **kw):
    from backend.models.job import Job, RuleViolation
    session = app.db_session_factory()
    job_id = str(uuid.uuid4())
    job = Job(id=job_id, user_id=user_id, method="pbix", source="Sales.pbix", status=status,
              started_at=datetime.datetime.utcnow(), summary_total=2, summary_passed=1, summary_failed=1, **kw)
    session.add(job)
    session.add_all([
        RuleViolation(job_id=job_id, category="dax_naming", target="Measure: Total Sales", status="pass",
                      message="ok", suggested_fix=""),
        RuleViolation(job_id=job_id, category="font_consistency", target="Visual: Title", status="fail",
                      message="Font Arial != Segoe UI", suggested_fix="Use Segoe UI", page_name="Overview"),
    ])
    session.commit()
    session.close()
    return job_id


# ---------------- Phase 1 ----------------

def test_excel_export_returns_valid_workbook(app, client):
    job_id = _add_job(app)
    res = client.get(f"/api/reports/{job_id}/excel")
    assert res.status_code == 200, res.get_json()
    wb = openpyxl.load_workbook(io.BytesIO(res.data))
    assert wb.sheetnames == ["Summary", "Findings"]
    rows = list(wb["Findings"].iter_rows(values_only=True))
    assert rows[0][0] == "Category" and len(rows) == 3


def test_result_never_uses_sample_measures(app, client):
    job_id = _add_job(app)
    data = client.get(f"/api/jobs/{job_id}/result").get_json()
    profile = data["dax_performance_profile"]
    assert profile["profiles"] == []
    assert "unavailable_reason" in profile
    names = str(data)
    assert "Total Revenue YTD" not in names and "Regional Filtered Sales" not in names


def test_analyze_dataset_skips_unused_scan_when_parser_ran():
    from backend.core.dax_analyzer import DaxAnalyzer
    measures = {"A": "SUM(T[x])", "B": "SUM(T[x])", "C": "[A] + 1"}
    full = DaxAnalyzer().analyze_dataset(measures, {}, layout_str="{}")
    dedup = DaxAnalyzer().analyze_dataset(measures, {}, layout_str="{}", include_unused_check=False)
    assert any(v["target"].startswith("Measure:") for v in full)
    assert not any(v["target"].startswith("Measure:") for v in dedup)
    assert [v["target"] for v in dedup] == ["Duplicate Measures: A"]


def test_service_job_uses_bounded_executor_and_tracker(app, client):
    from backend.api import routes_service
    from backend.core.job_progress import read_job_progress_meta
    assert routes_service.SERVICE_EXECUTOR._max_workers == Config.QA_MAX_WORKERS
    res = client.post("/api/service/test", json={
        "report_url": "https://app.powerbi.com/groups/me/reports/ac9a88b3-c3b3-408c-bee8-307a3ef9d0f1",
        "checks": ["naming"], "token": "MOCK_token",
    })
    assert res.status_code == 202
    job_id = res.get_json()["job_id"]
    deadline = time.time() + 120
    status = None
    while time.time() < deadline:
        status = client.get(f"/api/jobs/{job_id}/status").get_json()
        if status["status"] in ("complete", "failed", "cancelled"):
            break
        time.sleep(0.5)
    assert status["status"] == "complete", status
    meta = read_job_progress_meta(job_id)
    assert meta and meta["stage"] == "complete" and meta["total_units"] == 2


def test_cancel_queued_service_job(app, client):
    job_id = _add_job(app, status="queued")
    res = client.post(f"/api/jobs/{job_id}/cancel")
    assert res.get_json()["status"] == "cancelled"


def test_live_pbix_export_failure_is_explicit(monkeypatch):
    from backend.core import powerbi_api_client as mod
    monkeypatch.setattr(mod.requests, "get", lambda *a, **k: SimpleNamespace(status_code=403, text="Forbidden"))
    client = mod.PowerBIAPIClient("real-looking-token")
    with pytest.raises(mod.PBIXExportError):
        client.download_report_pbix("ws", "rid")


def test_real_playwright_without_report_fails_loudly():
    from backend.core.functional_tests import PlaywrightFunctionalTester
    tester = PlaywrightFunctionalTester("t1", "", base_url="http://127.0.0.1:5123")
    results = tester._run_real_tests()
    assert len(results) == 1 and results[0]["status"] == "fail"
    assert tester.base_url == "http://127.0.0.1:5123"


def test_profiler_rewrite_is_valid_dax():
    from backend.core.dax_performance_profiler import DaxPerformanceProfiler
    p = DaxPerformanceProfiler.profile_measure(
        "m", 'CALCULATE(SUM(S[a]), FILTER(ALL(S[r]), S[r] = "x"))')
    assert "\x02" not in p["optimized_dax"] and "KEEPFILTERS()" not in p["optimized_dax"]
    assert 'S[r] = "x"' in p["optimized_dax"]


# ---------------- Admin ----------------

def _supabase_user(monkeypatch, app, user):
    app.config.update(SUPABASE_URL="https://example.supabase.co", SUPABASE_ANON_KEY="anon")
    monkeypatch.setattr("backend.auth.requests.get",
                        lambda *a, **k: SimpleNamespace(status_code=200, json=lambda: user))


def test_admin_rejects_non_admin(monkeypatch, app, client):
    _supabase_user(monkeypatch, app, {"id": str(uuid.uuid4()), "email": "dev@example.com", "app_metadata": {}})
    res = client.get("/api/admin/settings", headers={"Authorization": "Bearer t"})
    assert res.status_code == 403


def test_admin_settings_persist_and_validate(monkeypatch, app, client):
    _supabase_user(monkeypatch, app, {"id": str(uuid.uuid4()), "email": "boss@example.com",
                                      "app_metadata": {"role": "admin"}})
    h = {"Authorization": "Bearer t"}
    assert client.post("/api/admin/settings", json={"bogus": 1}, headers=h).status_code == 400
    res = client.post("/api/admin/settings", json={"pixel_diff_tolerance": "2.5"}, headers=h)
    assert res.status_code == 200 and res.get_json()["settings"]["pixel_diff_tolerance"] == 2.5

    # Persisted: visible from a brand-new app instance on the same DB
    from backend.app import create_app
    other = create_app()
    other.config.update(SUPABASE_URL="https://example.supabase.co", SUPABASE_ANON_KEY="anon")
    got = other.test_client().get("/api/admin/settings", headers=h).get_json()
    assert got["settings"]["pixel_diff_tolerance"] == 2.5
    logs = other.test_client().get("/api/admin/audit-logs", headers=h).get_json()["audit_logs"]
    assert any(l["action"] == "SETTINGS_UPDATED" for l in logs)


# ---------------- Phase 2 ----------------

def test_stale_jobs_recovered(app):
    from backend.app import recover_stale_jobs, INTERRUPTED_MESSAGE
    from backend.models.job import Job
    running = _add_job(app, status="running")
    queued = _add_job(app, status="queued")
    assert recover_stale_jobs(app.db_session_factory) >= 2
    s = app.db_session_factory()
    for jid in (running, queued):
        job = s.get(Job, jid)
        assert job.status == "failed" and job.current_step == INTERRUPTED_MESSAGE
    s.close()


def test_spa_fallback_and_api_404(app, client):
    assert client.get("/api/does-not-exist").status_code == 404
    res = client.get("/jobs/123/report")
    if os.path.isdir(Config.FRONTEND_DIST):
        assert res.status_code == 200 and b'id="root"' in res.data
    else:
        assert res.status_code == 404


def test_writable_dirs_follow_data_dir():
    assert Config.UPLOAD_FOLDER.startswith(Config.DATA_DIR)
    assert Config.REPORT_FOLDER.startswith(Config.DATA_DIR)
    assert os.path.isfile(Config.RULES_CONFIG_PATH)


# ---------------- Phase 4 ----------------

def test_ai_is_opt_in(app, client):
    job_id = _add_job(app)
    assert client.get("/api/ai/status").get_json()["enabled"] is False
    assert client.post(f"/api/ai/jobs/{job_id}/dax-refactor", json={"measure_name": "x"}).status_code == 409
    summary = client.get(f"/api/ai/jobs/{job_id}/executive-summary").get_json()
    assert summary["source"] == "deterministic"
    assert "1 failed" in summary["headline"]


def test_schema_extraction_grounds_on_model():
    from backend.core.ai_assistant import extract_schema
    schema = extract_schema(["SUM(Sales[Amount])", "CALCULATE([X], 'Date Table'[Year] = 2025)"])
    assert schema == {"Date Table": ["Year"], "Sales": ["Amount"]}


def test_analyze_local_only_in_desktop_mode(app, client, monkeypatch, tmp_path):
    assert client.post("/api/pbix/analyze-local", json={"file_path": "x.pbix"}).status_code == 403
    monkeypatch.setattr(Config, "DESKTOP_MODE", True)
    assert client.post("/api/pbix/analyze-local", json={"file_path": str(tmp_path / "a.txt")}).status_code == 400
    assert client.post("/api/pbix/analyze-local", json={"file_path": str(tmp_path / "missing.pbix")}).status_code == 404


def test_local_pbix_job_keeps_users_file(app, client, monkeypatch, tmp_path):
    import shutil
    monkeypatch.setattr(Config, "DESKTOP_MODE", True)
    src = os.path.join(Config.SAMPLE_MODELS_DIR, "default_report.pbix")
    user_file = tmp_path / "My Report.pbix"
    shutil.copy(src, user_file)
    res = client.post("/api/pbix/analyze-local", json={"file_path": str(user_file), "run_functional": False,
                                                       "run_pdf": False, "run_excel": False})
    assert res.status_code == 202
    job_id = res.get_json()["job_id"]
    deadline = time.time() + 180
    status = None
    while time.time() < deadline:
        status = client.get(f"/api/jobs/{job_id}/status").get_json()
        if status["status"] in ("complete", "failed", "cancelled"):
            break
        time.sleep(0.5)
    assert status["status"] == "complete", status
    assert user_file.exists()


def test_oauth_loopback_handoff(app, client):
    assert client.get("/api/service/oauth/pending/abc123").status_code == 202
    page = client.get("/api/service/oauth/loopback?code=CODE1&state=abc123")
    assert page.status_code == 200 and b"Sign-in complete" in page.data
    got = client.get("/api/service/oauth/pending/abc123").get_json()
    assert got == {"status": "ready", "code": "CODE1", "state": "abc123"}
    # one-time use
    assert client.get("/api/service/oauth/pending/abc123").status_code == 202


def test_sync_is_noop_without_supabase(app, client):
    res = client.post("/api/sync/pending")
    assert res.status_code == 200 and res.get_json()["enabled"] is False
