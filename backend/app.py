import glob
import os
import sys
import datetime
import tempfile
import threading
import time
import zipfile

# Ensure UTF-8 output encoding on Windows to prevent 'charmap' codec crashes.
# A windowed (no-console) PyInstaller build has sys.stdout = None, so guard for that too.
for _stream_name in ("stdout", "stderr"):
    _stream = getattr(sys, _stream_name, None)
    if _stream is None:
        setattr(sys, _stream_name, open(os.devnull, "w", encoding="utf-8"))
    elif hasattr(_stream, "reconfigure"):
        try:
            _stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

from flask import Flask, abort, jsonify, redirect, send_file, send_from_directory
from flask_cors import CORS
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from backend.config import Config
from backend.models.job import Base, Job
import backend.models.admin  # noqa: F401  (registers admin tables on Base.metadata)
import backend.core.supabase_sync  # noqa: F401  (registers the local sync_state table)

INTERRUPTED_MESSAGE = "Interrupted by application close"


def recover_stale_jobs(session_factory):
    """Mark jobs left 'running' / 'queued' by a previous process as failed.

    In the single-process desktop app no other worker can own those jobs, so any such row
    is an orphan from a crash or a closed window. Returns the number of rows updated.
    """
    session = session_factory()
    try:
        # Web uploads are our own staged copies; remove those of the interrupted jobs.
        stale = session.query(Job).filter(Job.status.in_(("running", "queued"))).all()
        now = datetime.datetime.utcnow()
        for job in stale:
            job.status = "failed"
            job.current_step = INTERRUPTED_MESSAGE
            job.completed_at = now
            if not Config.DESKTOP_MODE:
                for path in glob.glob(os.path.join(Config.UPLOAD_FOLDER, f"{job.id}_*")):
                    try:
                        os.remove(path)
                    except OSError:
                        pass
        session.commit()
        return len(stale)
    finally:
        session.close()


def create_app():
    app = Flask(__name__, static_folder=None)
    app.config.from_object(Config)
    # Base URL Playwright uses to reach /api/reports/embed-harness. desktop.py overrides
    # this with the port it actually bound.
    app.config.setdefault("LOCAL_BASE_URL", os.getenv("LOCAL_BASE_URL") or f"http://127.0.0.1:{os.getenv('PORT', '5000')}")

    @app.errorhandler(413)
    def request_entity_too_large(_err):
        if not Config.DESKTOP_MODE:
            return jsonify(web_lite_limit_payload()), 413
        return jsonify({"error": f"Uploaded PBIX file exceeds the {Config.MAX_UPLOAD_MB} MB maximum limit."}), 413

    if Config.DESKTOP_MODE:
        # The desktop UI is served from this same origin; only allow loopback origins
        # (the Vite dev server included) instead of "*".
        CORS(app, resources={r"/api/*": {"origins": [
            r"http://127\.0\.0\.1(:\d+)?", r"http://localhost(:\d+)?",
        ]}})
    else:
        # Web deployment (Render) and local dev
        CORS(app, resources={r"/*": {"origins": "*"}})

    # Initialize SQLAlchemy database engine
    connect_args = {"check_same_thread": False} if "sqlite" in Config.DATABASE_URL else {}
    engine = create_engine(Config.DATABASE_URL, connect_args=connect_args, pool_pre_ping=True)

    db_session_factory = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    app.db_session_factory = db_session_factory
    app.db_engine = engine

    # Generate tables if they do not exist
    Base.metadata.create_all(bind=engine)

    # Allow web-only demo user_id (11111111-...) to insert jobs in shared Postgres
    if not Config.DESKTOP_MODE and "postgresql" in Config.DATABASE_URL:
        try:
            from sqlalchemy import text
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE jobs DROP CONSTRAINT IF EXISTS jobs_user_id_fkey"))
        except Exception as fk_ex:
            print(f"Notice: could not drop jobs_user_id_fkey: {fk_ex}")

    if not Config.DESKTOP_MODE:
        # A restarted or redeployed container can never finish the jobs it was running.
        recover_stale_jobs(db_session_factory)

    from backend.api.routes_desktop_auth import desktop_auth_bp
    from backend.api.routes_demo_auth import demo_auth_bp
    from backend.api.routes_pbix import pbix_bp, web_lite_limit_payload
    from backend.api.routes_service import service_bp
    from backend.api.routes_jobs import jobs_bp
    from backend.api.routes_admin import admin_bp
    from backend.api.routes_ai import ai_bp

    app.register_blueprint(pbix_bp)
    app.register_blueprint(service_bp)
    app.register_blueprint(jobs_bp)
    app.register_blueprint(admin_bp)
    app.register_blueprint(ai_bp)
    app.register_blueprint(desktop_auth_bp)
    app.register_blueprint(demo_auth_bp)

    def _local_desktop_exe_path():
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        candidates = [
            os.path.join(root, "dist", "PBI-QA-Suite-Setup.exe"),
            os.path.join(root, "dist", "PBI-QA-Suite.exe"),
            os.path.join(os.path.dirname(root), "PowerBI-QATesting-Application", "dist", "PBI-QA-Suite-Setup.exe"),
            os.path.join(os.path.dirname(root), "PowerBI-QATesting-Application", "dist", "PBI-QA-Suite.exe"),
        ]
        for c in candidates:
            if os.path.isfile(c):
                return c
        return None

    def _local_desktop_bundle_dir():
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        candidates = [
            os.path.join(root, "dist", "PBI-QA-Suite"),
            os.path.join(os.path.dirname(root), "PowerBI-QATesting-Application", "dist", "PBI-QA-Suite"),
        ]
        for c in candidates:
            if os.path.isfile(os.path.join(c, "PBI-QA-Suite.exe")):
                return c
        return None

    def _local_desktop_version_info():
        import json
        from backend.version import __version__
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        meta_path = os.path.join(root, "dist", "desktop_version.json")
        info = {"version": __version__, "release_notes": "", "updated_at": None, "file_size_mb": None}
        if os.path.isfile(meta_path):
            try:
                with open(meta_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if isinstance(data, dict):
                    info.update(data)
            except Exception:
                pass
        exe_path = _local_desktop_exe_path()
        if exe_path and os.path.isfile(exe_path):
            info["file_size_mb"] = round(os.path.getsize(exe_path) / (1024 * 1024), 1)
            info["download_url"] = f"/api/desktop/download?v={info.get('version', '2.0.0')}"
        elif Config.DESKTOP_DOWNLOAD_URL:
            info["download_url"] = Config.DESKTOP_DOWNLOAD_URL
        else:
            info["download_url"] = None
        return info

    @app.route('/api/desktop/version', methods=['GET'])
    def desktop_version():
        return jsonify(_local_desktop_version_info())

    @app.route('/api/health', methods=['GET'])
    def health_check():
        dl_url = Config.DESKTOP_DOWNLOAD_URL
        v_info = _local_desktop_version_info()
        if not dl_url and not Config.DESKTOP_MODE and (_local_desktop_exe_path() or _local_desktop_bundle_dir()):
            dl_url = v_info.get("download_url") or "/api/desktop/download"
        return jsonify({
            "status": "healthy",
            "app": "PBI QA Suite API",
            "mock_mode": Config.MOCK_SERVICE,
            "desktop_mode": Config.DESKTOP_MODE,
            "ai_features": Config.AI_FEATURES_ENABLED,
            "edition": Config.EDITION,
            "is_desktop": Config.DESKTOP_MODE,
            "max_upload_mb": Config.MAX_UPLOAD_MB,
            "desktop_download_url": dl_url,
            "desktop_version": v_info.get("version"),
            "web_app_url": Config.WEB_APP_URL,
            "demo_only": Config.DEMO_ONLY,
        })

    _desktop_zip_lock = threading.Lock()

    _release_cache = {"ts": 0.0, "data": None}

    @app.route('/api/desktop/latest-release', methods=['GET'])
    def latest_desktop_release():
        import requests as req_lib
        from backend.version import __version__
        now = time.time()
        if _release_cache["data"] and (now - _release_cache["ts"] < 300):
            return jsonify(_release_cache["data"])
        repo = os.getenv("DESKTOP_GITHUB_REPO", "vtabsquare/Power-QA-Application-Heavy-Version")
        result = {
            "version": None,
            "tag": None,
            "release_url": f"https://github.com/{repo}/releases/latest",
            "download_url": Config.DESKTOP_DOWNLOAD_URL or None,
            "current_version": __version__,
            "update_available": False,
        }
        headers = {"Accept": "application/vnd.github+json"}
        gh_token = os.getenv("GITHUB_TOKEN", "").strip()
        if gh_token:
            headers["Authorization"] = f"Bearer {gh_token}"
        try:
            r = req_lib.get(
                f"https://api.github.com/repos/{repo}/releases/latest",
                headers=headers,
                timeout=5,
            )
            if r.status_code == 200:
                rel = r.json()
                tag = str(rel.get("tag_name") or "").strip()
                ver = tag.lstrip("vV")
                assets = rel.get("assets") or []
                exe_asset = next((a for a in assets if str(a.get("name", "")).lower().endswith(".exe")), None)
                result["tag"] = tag
                result["version"] = ver
                result["release_url"] = rel.get("html_url") or result["release_url"]
                if exe_asset and exe_asset.get("browser_download_url"):
                    result["download_url"] = exe_asset["browser_download_url"]
        except Exception:
            pass

        # Fallback: follow github.com/<repo>/releases/latest redirect if API was rate-limited
        if not result["version"]:
            try:
                web_r = req_lib.head(f"https://github.com/{repo}/releases/latest", allow_redirects=True, timeout=5)
                if "/releases/tag/" in web_r.url:
                    tag = web_r.url.rsplit("/releases/tag/", 1)[-1].split("?")[0].strip()
                    result["tag"] = tag
                    result["version"] = tag.lstrip("vV")
                    result["release_url"] = web_r.url
            except Exception:
                pass

        # Final fallback to bundled version so Web Lite always shows the banner
        if not result["version"] and not Config.DESKTOP_MODE:
            result["tag"] = f"v{__version__}"
            result["version"] = __version__

        if result["version"] and result["version"] != __version__:
            try:
                cur_t = tuple(int(x) for x in __version__.split(".")[:3])
                new_t = tuple(int(x) for x in result["version"].split(".")[:3])
                result["update_available"] = new_t > cur_t
            except ValueError:
                result["update_available"] = result["version"] != __version__

        if result["version"]:
            _release_cache["ts"] = now
            _release_cache["data"] = result
        return jsonify(result)

    @app.route('/api/desktop/download', methods=['GET'])
    def download_desktop_bundle():
        from flask import request as flask_request
        from backend.auth import verify_demo_token
        auth_header = flask_request.headers.get("Authorization", "")
        token = auth_header.removeprefix("Bearer ").strip() if auth_header.startswith("Bearer ") else ""
        if not Config.DESKTOP_MODE and ((token and verify_demo_token(token)) or flask_request.args.get("demo") == "1"):
            return jsonify({
                "error": "Desktop download is locked in the Demo version. Contact sales for full access.",
                "code": "DEMO_LOCKED",
            }), 403
        if Config.DESKTOP_DOWNLOAD_URL:
            return redirect(Config.DESKTOP_DOWNLOAD_URL)
        exe_path = _local_desktop_exe_path()
        if exe_path:
            return send_file(
                exe_path,
                mimetype="application/vnd.microsoft.portable-executable",
                as_attachment=True,
                download_name=os.path.basename(exe_path),
            )
        bundle_dir = _local_desktop_bundle_dir()
        if not bundle_dir:
            return jsonify({"error": "Desktop package not found on this machine."}), 404
        # Build in system TEMP (outside OneDrive) with a lock so Windows/OneDrive doesn't lock .tmp
        zip_path = os.path.join(tempfile.gettempdir(), "PBI-QA-Suite-Desktop.zip")
        exe_mtime = os.path.getmtime(os.path.join(bundle_dir, "PBI-QA-Suite.exe"))
        with _desktop_zip_lock:
            if not os.path.isfile(zip_path) or os.path.getmtime(zip_path) < exe_mtime:
                tmp_zip = os.path.join(tempfile.gettempdir(), f"PBI-QA-Suite-Desktop-{os.getpid()}.tmp.zip")
                with zipfile.ZipFile(tmp_zip, "w", zipfile.ZIP_DEFLATED) as zf:
                    for cur_root, _, files in os.walk(bundle_dir):
                        for fn in files:
                            fp = os.path.join(cur_root, fn)
                            arc = os.path.join("PBI-QA-Suite", os.path.relpath(fp, bundle_dir))
                            zf.write(fp, arc)
                for attempt in range(5):
                    try:
                        os.replace(tmp_zip, zip_path)
                        break
                    except PermissionError:
                        if attempt == 4:
                            zip_path = tmp_zip
                        else:
                            time.sleep(0.4)
        return send_file(
            zip_path,
            mimetype="application/zip",
            as_attachment=True,
            download_name="PBI-QA-Suite-Desktop.zip",
        )

    # ---- Built React app (frontend/dist) with SPA fallback ----
    dist_dir = Config.FRONTEND_DIST

    @app.route('/', defaults={'path': ''})
    @app.route('/<path:path>')
    def serve_spa(path):
        if path == "api" or path.startswith("api/"):
            abort(404)
        if not os.path.isdir(dist_dir):
            return jsonify({
                "error": "Frontend build not found. Run 'npm run build' in frontend/.",
                "expected_path": dist_dir,
            }), 404
        if path:
            full = os.path.normpath(os.path.join(dist_dir, path))
            if full.startswith(os.path.normpath(dist_dir)) and os.path.isfile(full):
                return send_from_directory(dist_dir, path)
        # Client-side routes (/jobs/123/report, /history, ...) all get index.html
        response = send_from_directory(dist_dir, "index.html")
        response.headers["Cache-Control"] = "no-cache"
        return response

    @app.errorhandler(404)
    def not_found(_err):
        return jsonify({"error": "Not found"}), 404

    return app


app = create_app()

if __name__ == '__main__':
    port = int(os.getenv("PORT", 5000))
    app.run(host="0.0.0.0", port=port, debug=True, use_reloader=False)
