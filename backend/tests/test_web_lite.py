"""Web Lite limits, shared-server admin rules, centralized desktop login and two-way job sync."""
import base64
import datetime
import hashlib
import io
import os
import subprocess
import sys
import time
import uuid
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

import pytest

import backend.api.routes_desktop_auth as da
from backend.app import create_app, recover_stale_jobs
from backend.config import Config
from backend.core import supabase_sync as ss
from backend.models.job import Job, RuleViolation

ME, OTHER = str(uuid.uuid4()), str(uuid.uuid4())
H = {"Authorization": "Bearer tok"}


@pytest.fixture()
def app():
    app = create_app()
    # backend/.env may hold a real Supabase project; tests must never talk to it.
    app.config.update(TESTING=True, SUPABASE_URL="", SUPABASE_ANON_KEY="")
    return app


@pytest.fixture()
def client(app):
    return app.test_client()


def sign_in(monkeypatch, app, user_id=ME, email="me@example.com", role=None):
    app.config.update(SUPABASE_URL="https://example.supabase.co", SUPABASE_ANON_KEY="anon")
    user = {"id": user_id, "email": email, "app_metadata": {"role": role} if role else {}}
    monkeypatch.setattr("backend.auth.requests.get",
                        lambda *a, **k: SimpleNamespace(status_code=200, json=lambda: user))


def add_job(app, user_id=ME, status="complete", **kw):
    s = app.db_session_factory()
    job = Job(id=str(uuid.uuid4()), user_id=user_id, method="pbix", source="a.pbix", status=status, **kw)
    s.add(job)
    s.commit()
    job_id = job.id
    s.close()
    return job_id


def put(folder, name):
    path = os.path.join(folder, name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(b"x" * 2048)
    return path


def run_config(code, **env):
    root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    out = subprocess.run([sys.executable, "-c", "from backend.config import Config as C;" + code], cwd=root,
                         env={**os.environ, **env}, capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    return out.stdout.split()


# ---------------- edition and limits ----------------

def test_edition_defaults(tmp_path):
    show = "print(C.EDITION, C.MAX_UPLOAD_MB, C.QA_MAX_WORKERS)"
    assert run_config(show, PBI_QA_DESKTOP="false", PBI_QA_DATA_DIR=str(tmp_path)) == ["web_lite", "25", "1"]
    assert run_config(show, PBI_QA_DESKTOP="1", PBI_QA_DATA_DIR=str(tmp_path)) == ["desktop_heavy", "200", "2"]


def test_sync_is_off_when_web_uses_the_shared_postgres(tmp_path):
    env = {"PBI_QA_DATA_DIR": str(tmp_path), "SUPABASE_SYNC_ENABLED": "true", "PBI_QA_DESKTOP": "false"}
    show = "print(C.SUPABASE_SYNC_ENABLED)"
    assert run_config(show, DATABASE_URL="postgresql://h/db", **env) == ["False"]
    assert run_config(show, DATABASE_URL="sqlite:///x.db", **env) == ["True"]


def test_links_must_be_https_or_this_pc(tmp_path):
    env = {"PBI_QA_DATA_DIR": str(tmp_path)}
    show = "print(repr(C.WEB_APP_URL))"
    assert run_config(show, WEB_APP_URL="http://evil.example", **env) == ["''"]
    assert run_config(show, WEB_APP_URL="http://localhost:5001/", **env) == ["'http://localhost:5001'"]
    assert run_config(show, WEB_APP_URL="https://app.example.com", **env) == ["'https://app.example.com'"]


def test_packaged_app_reads_build_config_with_bom(tmp_path):
    # Windows PowerShell writes build_config.json with a BOM; the packaged app must still read it.
    (tmp_path / "backend").mkdir()
    (tmp_path / "backend" / "build_config.json").write_text('{"SUPABASE_URL": "https://p.supabase.co"}', encoding="utf-8-sig")
    env = {k: v for k, v in os.environ.items() if not k.startswith("SUPABASE")}
    code = (f"import sys; sys.frozen=True; sys._MEIPASS={str(tmp_path)!r};"
            "from backend.config import Config as C; print(C.SUPABASE_URL, C.EDITION)")
    root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    out = subprocess.run([sys.executable, "-c", code], cwd=root, env=env, capture_output=True, text=True, timeout=60)
    assert out.stdout.split() == ["https://p.supabase.co", "desktop_heavy"], out.stderr


def test_health_exposes_edition(client):
    body = client.get("/api/health").get_json()
    assert body["edition"] == "web_lite" and body["is_desktop"] is False and body["max_upload_mb"] == 25
    assert "desktop_download_url" in body and "web_app_url" in body


@pytest.mark.parametrize("extra", [1, 5 * 1024 * 1024])  # inside and beyond Flask's own request cap
def test_web_rejects_large_pbix(client, extra):
    before = os.listdir(Config.UPLOAD_FOLDER)
    res = client.post("/api/pbix/upload", data={"file": (io.BytesIO(b"\0" * (25 * 1024 * 1024 + extra)), "big.pbix")})
    assert res.status_code == 413
    assert res.get_json()["code"] == "WEB_LITE_SIZE_LIMIT" and res.get_json()["max_upload_mb"] == 25
    assert os.listdir(Config.UPLOAD_FOLDER) == before


def test_upload_is_deleted_and_pdf_can_be_rebuilt(client):
    with open(os.path.join(Config.SAMPLE_MODELS_DIR, "default_report.pbix"), "rb") as f:
        res = client.post("/api/pbix/upload", data={"file": (f, "small.pbix")})
    job_id = res.get_json()["job_id"]
    deadline = time.time() + 60
    while time.time() < deadline:
        status = client.get(f"/api/jobs/{job_id}/status").get_json()["status"]
        if status in ("complete", "failed"):
            break
        time.sleep(0.3)
    assert status == "complete"
    time.sleep(0.5)
    assert not [n for n in os.listdir(Config.UPLOAD_FOLDER) if n.startswith(job_id)]
    os.remove(os.path.join(Config.REPORT_FOLDER, f"report_{job_id}.pdf"))
    pdf = client.get(f"/api/jobs/{job_id}/report.pdf")
    assert pdf.status_code == 200 and pdf.data.startswith(b"%PDF")


def test_restart_fails_orphans_and_removes_their_upload(app):
    job_id = add_job(app, status="running")
    path = put(Config.UPLOAD_FOLDER, f"{job_id}_a.pbix")
    keep = put(Config.UPLOAD_FOLDER, f"{uuid.uuid4()}_other.pbix")
    recover_stale_jobs(app.db_session_factory)
    assert not os.path.exists(path) and os.path.exists(keep)


def test_auth_required_refuses_unconfigured_server(app, client):
    app.config.update(AUTH_REQUIRED=True, SUPABASE_URL="", SUPABASE_ANON_KEY="")
    assert client.get("/api/jobs").status_code == 503


def test_desktop_mode_always_requires_auth(tmp_path, app, client, monkeypatch):
    assert run_config("print(C.AUTH_REQUIRED)", PBI_QA_DESKTOP="1", PBI_QA_DATA_DIR=str(tmp_path)) == ["True"]
    app.config.update(TESTING=False, SUPABASE_URL="", SUPABASE_ANON_KEY="")
    monkeypatch.setattr(Config, "DESKTOP_MODE", True)
    assert client.get("/api/jobs").status_code == 503
    app.config.update(SUPABASE_URL="https://example.supabase.co", SUPABASE_ANON_KEY="anon")
    assert client.get("/api/jobs").status_code == 401


# ---------------- shared-server admin rules ----------------

def test_web_user_sees_and_purges_only_own_files(monkeypatch, app, client):
    mine, theirs = add_job(app), add_job(app, OTHER)
    running = add_job(app, status="running")
    my_pdf = put(Config.REPORT_FOLDER, f"report_{mine}.pdf")
    my_img = put(Config.REPORT_FOLDER, os.path.join("regression", mine, "diff_0.png"))
    their_pdf = put(Config.REPORT_FOLDER, f"report_{theirs}.pdf")
    busy = put(Config.UPLOAD_FOLDER, f"{running}_a.pbix")
    sign_in(monkeypatch, app)
    ov = client.get("/api/admin/overview", headers=H).get_json()
    assert ov["is_admin"] is False and ov["settings"] == {} and ov["total_users"] is None
    res = client.post("/api/admin/storage/purge", json={"days": 0, "target": "all"}, headers=H)
    assert res.status_code == 200 and res.get_json()["deleted_files_count"] == 2
    assert not os.path.exists(my_pdf) and not os.path.exists(my_img)
    assert os.path.exists(their_pdf) and os.path.exists(busy)
    for url in ("users", "audit-logs", "settings"):
        assert client.get(f"/api/admin/{url}", headers=H).status_code == 403


def test_web_admin_role_and_desktop_parity(monkeypatch, app, client):
    sign_in(monkeypatch, app, role="admin")
    assert client.get("/api/admin/settings", headers=H).get_json()["settings"]["max_upload_mb"] == 25
    sign_in(monkeypatch, app)
    monkeypatch.setattr(Config, "DESKTOP_MODE", True)
    assert client.get("/api/admin/settings", headers=H).status_code == 200


# ---------------- centralized desktop login ----------------

@pytest.fixture()
def handoff(monkeypatch, app, client):
    """Desktop and web side in one process; DESKTOP_MODE is switched per call."""
    sign_in(monkeypatch, app)
    monkeypatch.setattr(Config, "WEB_APP_URL", "http://localhost:5001")
    da._CODES.clear()
    da._LOGINS.clear()

    def call(desktop, method, path, **kw):
        monkeypatch.setattr(Config, "DESKTOP_MODE", desktop)
        return getattr(client, method)(f"/api/auth/desktop/{path}", **kw)

    def web_token(url, json, timeout):
        res = call(False, "post", "token", json=json)
        Config.DESKTOP_MODE = True
        return SimpleNamespace(status_code=res.status_code, json=res.get_json)

    monkeypatch.setattr(da.requests, "post", web_token)
    return call


def begin(call):
    started = call(True, "post", "start").get_json()
    url = urlsplit(started["url"])
    assert url.path == "/desktop-login"
    return started["login_id"], {k: v[0] for k, v in parse_qs(url.query).items()}


def test_desktop_login_end_to_end(handoff):
    login_id, q = begin(handoff)
    assert handoff(True, "post", "status", json={"login_id": login_id}).get_json() == {"status": "pending"}
    code = handoff(False, "post", "authorize", json={"challenge": q["challenge"], "refresh_token": "r1"}, headers=H).get_json()["code"]
    page = handoff(True, "get", f"callback?code={code}&state={q['state']}")
    assert page.status_code == 200 and b"Login successful" in page.data and b"r1" not in page.data
    done = handoff(True, "post", "status", json={"login_id": login_id}).get_json()
    assert done == {"status": "complete", "session": {"access_token": "tok", "refresh_token": "r1"}}
    assert handoff(True, "post", "status", json={"login_id": login_id}).get_json() == {"status": "expired"}
    assert handoff(True, "get", f"callback?code={code}&state={q['state']}").status_code == 400


def test_code_is_single_use_and_bound_to_the_verifier(handoff):
    verifier = "v" * 43
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()

    def new_code():
        return handoff(False, "post", "authorize", json={"challenge": challenge, "refresh_token": "r"}, headers=H).get_json()["code"]

    code = new_code()
    assert handoff(False, "post", "token", json={"code": code, "code_verifier": "wrong"}).status_code == 400
    assert handoff(False, "post", "token", json={"code": code, "code_verifier": verifier}).status_code == 400
    code = new_code()
    da._CODES[code]["ts"] -= da.CODE_TTL_SECONDS + 1
    assert handoff(False, "post", "token", json={"code": code, "code_verifier": verifier}).status_code == 400


def test_login_rejects_bad_state_code_and_missing_account(handoff):
    login_id, q = begin(handoff)
    assert handoff(True, "get", "callback?code=x&state=nope").status_code == 400
    assert handoff(True, "get", f"callback?code=bad&state={q['state']}").status_code == 502
    assert handoff(True, "post", "status", json={"login_id": login_id}).get_json()["status"] == "error"
    assert handoff(False, "post", "authorize", json={"challenge": q["challenge"], "refresh_token": "r"}).status_code == 401


def test_login_endpoints_exist_only_in_their_edition(handoff):
    for path in ("start", "status", "cancel"):
        assert handoff(False, "post", path, json={}).status_code == 404
    assert handoff(True, "post", "token", json={}).status_code == 404
    assert handoff(True, "post", "start", headers={"Host": "evil.example:5000"}).status_code == 403


# ---------------- two-way history ----------------

def test_desktop_claims_jobs_recorded_without_login(app):
    job_id = add_job(app, ss.LOCAL_DEV_USER_ID)
    s = app.db_session_factory()
    assert ss.claim_local_jobs(s, ss.LOCAL_DEV_USER_ID) == 0
    assert ss.claim_local_jobs(s, ME) >= 1
    assert s.get(Job, job_id).user_id == ME
    s.close()


def test_pull_adds_cloud_jobs_once(monkeypatch, app):
    job_id = str(uuid.uuid4())
    foreign = str(uuid.uuid4())
    jobs = {job_id: ME, foreign: OTHER}
    monkeypatch.setattr(ss, "sync_available", lambda *a: True)
    violations = [{"job_id": job_id, "category": "dax_naming", "target": f"m{i}", "status": "pass", "message": "ok"} for i in range(1500)]

    def rows(path, params, token):
        if path == "rule_violations":
            return violations[params["offset"]:params["offset"] + params["limit"]]
        if params["select"] == "id":
            return [{"id": i} for i in jobs]
        i = params["id"][3:]
        return [{"id": i, "user_id": jobs[i], "method": "pbix", "source": "web.pbix", "status": "complete",
                 "started_at": "2026-12-22T10:00:00+05:30", "completed_at": "2026-12-22T04:31:00Z", "summary_total": 1500}]

    monkeypatch.setattr(ss, "_get_rows", rows)
    assert ss.pull_remote_jobs(app.db_session_factory, ME, "t") == {"pulled": 1, "pull_errors": []}
    assert ss.pull_remote_jobs(app.db_session_factory, ME, "t")["pulled"] == 0
    s = app.db_session_factory()
    assert s.get(Job, job_id).started_at == datetime.datetime(2026, 12, 22, 4, 30)
    assert s.query(RuleViolation).filter_by(job_id=job_id).count() == 1500
    assert s.get(ss.SyncState, job_id).synced_at is not None  # never pushed back
    assert s.get(Job, foreign) is None
    s.close()


def test_pull_failure_does_not_break_history(monkeypatch, app):
    monkeypatch.setattr(ss, "sync_available", lambda *a: True)

    def boom(*a):
        raise RuntimeError("offline")
    monkeypatch.setattr(ss, "_get_rows", boom)
    assert ss.pull_remote_jobs(app.db_session_factory, ME, "t")["pulled"] == 0


def test_push_marks_job_finished_only_after_its_findings(monkeypatch, app):
    job_id = add_job(app)
    calls = []

    def post(url, headers, json, timeout):
        calls.append(json["status"] if "/jobs" in url else "findings")
        return SimpleNamespace(status_code=201, text="")
    monkeypatch.setattr(ss.requests, "post", post)
    monkeypatch.setattr(ss.requests, "delete", lambda *a, **k: SimpleNamespace(status_code=204, text=""))
    s = app.db_session_factory()
    ss._push_job(s.get(Job, job_id), [RuleViolation(job_id=job_id, category="c", status="pass")], "t")
    s.close()
    assert calls == ["running", "findings", "complete"]


# ---------------- web-only demo mode ----------------

def test_demo_login_web_only(client, monkeypatch):
    monkeypatch.setattr(Config, "DEMO_ALLOW_MULTIPLE_UPLOADS", False)
    assert client.post("/api/auth/demo-login", json={"email": "vtabpublicuser@gmail.com", "password": "wrong"}).status_code == 401
    res = client.post("/api/auth/demo-login", json={"email": "vtabpublicuser@gmail.com", "password": "Vtab@123"})
    assert res.status_code == 200
    body = res.get_json()
    assert body["user"]["email"] == "vtabpublicuser@gmail.com"
    assert body["user"]["is_demo"] is True
    token = body["access_token"]
    status = client.get("/api/auth/demo-status", headers={"Authorization": f"Bearer {token}"})
    assert status.status_code == 200 and status.get_json() == {"is_demo": True, "upload_used": False, "remaining_uploads": 1}

    monkeypatch.setattr(Config, "DESKTOP_MODE", True)
    assert client.post("/api/auth/demo-login", json={"email": "vtabpublicuser@gmail.com", "password": "Vtab@123"}).status_code == 404


def test_demo_downloads_locked_and_one_upload_per_ip(app, client, monkeypatch):
    monkeypatch.setattr(Config, "DEMO_ALLOW_MULTIPLE_UPLOADS", False)
    token = client.post("/api/auth/demo-login", json={"email": "vtabpublicuser@gmail.com", "password": "Vtab@123"}).get_json()["access_token"]
    dh = {"Authorization": f"Bearer {token}"}

    # Downloads are locked for demo user
    job_id = add_job(app, user_id="11111111-1111-4111-8111-111111111111")
    for path in (f"/api/jobs/{job_id}/report.pdf", f"/api/reports/{job_id}/pdf", f"/api/reports/{job_id}/excel", "/api/desktop/download"):
        r = client.get(path, headers=dh)
        assert r.status_code == 403 and r.get_json()["code"] == "DEMO_LOCKED"

    # First upload from IP 10.0.0.1 succeeds
    pbix_path = os.path.join(Config.SAMPLE_MODELS_DIR, "default_report.pbix")
    with open(pbix_path, "rb") as f:
        r1 = client.post("/api/pbix/upload", data={"file": (f, "demo1.pbix")}, headers={**dh, "X-Forwarded-For": "10.0.0.1"})
    assert r1.status_code == 202

    # Demo status reflects used upload for that IP
    st = client.get("/api/auth/demo-status", headers={**dh, "X-Forwarded-For": "10.0.0.1"}).get_json()
    assert st["upload_used"] is True and st["remaining_uploads"] == 0

    # Second upload from same IP is blocked
    with open(pbix_path, "rb") as f:
        r2 = client.post("/api/pbix/upload", data={"file": (f, "demo2.pbix")}, headers={**dh, "X-Forwarded-For": "10.0.0.1"})
    assert r2.status_code == 403 and r2.get_json()["code"] == "DEMO_UPLOAD_LIMIT"

    # Different IP is allowed once
    with open(pbix_path, "rb") as f:
        r3 = client.post("/api/pbix/upload", data={"file": (f, "demo3.pbix")}, headers={**dh, "X-Forwarded-For": "10.0.0.2"})
    assert r3.status_code == 202
