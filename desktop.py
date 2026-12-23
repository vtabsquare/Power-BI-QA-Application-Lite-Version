"""
PBI QA Suite - Windows desktop entrypoint.

Runs the Flask API + built React UI in a single local process on 127.0.0.1 and shows it in
a native Edge WebView2 window (PyWebView). All analysis uses this PC's RAM; writable data
lives in %LOCALAPPDATA%\\PBI-QA-Suite\\.

    python desktop.py            # from source (after: cd frontend && npm run build)
    PBI-QA-Suite.exe             # packaged build
"""
import json
import logging
import os
import socket
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser

# Must be set before backend.config is imported anywhere.
os.environ.setdefault("PBI_QA_DESKTOP", "1")

PREFERRED_PORTS = [5000] + list(range(5010, 5020))
HOST = "127.0.0.1"


def _port_is_free(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind((HOST, port))
            return True
        except OSError:
            return False


def choose_port():
    """5000 first (the documented Azure / Supabase redirect origin), then a small fixed range
    so the origin - and with it the saved sign-in - stays stable, then any free port."""
    forced = os.getenv("PBI_QA_PORT")
    if forced and forced.isdigit() and _port_is_free(int(forced)):
        return int(forced)
    for port in PREFERRED_PORTS:
        if _port_is_free(port):
            return port
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind((HOST, 0))
        return s.getsockname()[1]


PORT = choose_port()
# The UI is loaded from http://localhost:<port> (Azure accepts http://localhost redirect URIs
# for public desktop clients); Flask binds to the IPv4 loopback only.
UI_ORIGIN = f"http://localhost:{PORT}"
os.environ["PORT"] = str(PORT)
os.environ["LOCAL_BASE_URL"] = f"http://{HOST}:{PORT}"

from backend.config import Config  # noqa: E402
from backend.version import APP_NAME, __version__  # noqa: E402


def _setup_logging():
    log_dir = os.path.join(Config.DATA_DIR, "logs")
    os.makedirs(log_dir, exist_ok=True)
    log_path = os.path.join(log_dir, "pbi_qa_suite.log")
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        handlers=[logging.FileHandler(log_path, encoding="utf-8")],
    )
    if Config.FROZEN:
        # Windowed build: there is no console, so send print() output to the log file too.
        stream = open(log_path, "a", encoding="utf-8", buffering=1)
        sys.stdout = stream
        sys.stderr = stream
    return log_path


LOG_PATH = _setup_logging()
log = logging.getLogger("desktop")

import webview  # noqa: E402
from werkzeug.serving import make_server  # noqa: E402

from backend.app import create_app, recover_stale_jobs  # noqa: E402

flask_app = create_app()
flask_app.config["LOCAL_BASE_URL"] = os.environ["LOCAL_BASE_URL"]


# ---------------------------------------------------------------------------
# Flask server thread
# ---------------------------------------------------------------------------

class ServerThread(threading.Thread):
    def __init__(self, app, host, port):
        super().__init__(daemon=True, name="flask-server")
        self.server = make_server(host, port, app, threaded=True)

    def run(self):
        log.info("Flask listening on http://%s:%s", HOST, PORT)
        self.server.serve_forever()

    def shutdown(self):
        self.server.shutdown()


def wait_for_server(timeout=20):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"http://{HOST}:{PORT}/api/health", timeout=1) as r:
                if r.status == 200:
                    return True
        except (urllib.error.URLError, OSError):
            time.sleep(0.15)
    return False


# ---------------------------------------------------------------------------
# Update check (release JSON manifest)
# ---------------------------------------------------------------------------

UPDATE_INFO = {"checked": False, "available": False}


def _version_tuple(v):
    return tuple(int(p) if p.isdigit() else 0 for p in str(v).lstrip("v").split("."))


def check_for_updates():
    """Manifest format: {"version": "2.1.0", "url": "https://.../PBI-QA-Suite-Setup.exe", "notes": "..."}"""
    url = Config.UPDATE_MANIFEST_URL
    if not url or not url.lower().startswith("https://"):
        UPDATE_INFO.update(checked=True, available=False, reason="No update manifest configured")
        return
    try:
        req = urllib.request.Request(url, headers={"User-Agent": f"PBI-QA-Suite/{__version__}"})
        with urllib.request.urlopen(req, timeout=8) as r:
            manifest = json.loads(r.read().decode("utf-8"))
        latest = str(manifest.get("version", ""))
        download = str(manifest.get("url", ""))
        UPDATE_INFO.update(
            checked=True,
            available=bool(latest) and _version_tuple(latest) > _version_tuple(__version__),
            latest_version=latest,
            download_url=download if download.lower().startswith("https://") else "",
            notes=str(manifest.get("notes", ""))[:500],
        )
    except Exception as e:  # network errors must never block the app
        UPDATE_INFO.update(checked=True, available=False, reason=f"Update check failed: {e}")
        log.info("Update check failed: %s", e)


# ---------------------------------------------------------------------------
# JS bridge: window.pywebview.api.*
# ---------------------------------------------------------------------------

def _dialog_type(name):
    """pywebview >= 5 uses webview.FileDialog.OPEN/SAVE; older versions OPEN_DIALOG/SAVE_DIALOG."""
    fd = getattr(webview, "FileDialog", None)
    if fd is not None:
        return getattr(fd, name)
    return getattr(webview, f"{name}_DIALOG")


class DesktopAPI:
    def __init__(self):
        self._window = None

    def set_window(self, window):
        self._window = window

    # -- app info -----------------------------------------------------------
    def get_app_info(self):
        return {
            "name": APP_NAME,
            "version": __version__,
            "port": PORT,
            "origin": UI_ORIGIN,
            "data_dir": Config.DATA_DIR,
            "log_path": LOG_PATH,
            "update": dict(UPDATE_INFO),
        }

    # -- native dialogs ----------------------------------------------------------
    def select_pbix_file(self):
        """Native Windows open-file dialog filtered to *.pbix. Returns details or None."""
        result = self._window.create_file_dialog(
            _dialog_type("OPEN"),
            allow_multiple=False,
            file_types=("Power BI files (*.pbix)", "All files (*.*)"),
        )
        if not result:
            return None
        path = result[0] if isinstance(result, (list, tuple)) else result
        try:
            size = os.path.getsize(path)
        except OSError:
            size = None
        return {"path": path, "name": os.path.basename(path), "size": size}

    def save_report_file(self, url, default_filename, auth_token=None):
        """Native Save As dialog, then download `url` from the local API straight to disk."""
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme or parsed.netloc or not parsed.path.startswith("/api/"):
            return {"saved": False, "error": "Only local /api/ downloads can be saved."}

        safe_name = os.path.basename(default_filename or "report") or "report"
        ext = os.path.splitext(safe_name)[1].lower()
        file_types = {
            ".pdf": ("PDF document (*.pdf)",),
            ".xlsx": ("Excel workbook (*.xlsx)",),
            ".html": ("HTML file (*.html)",),
        }.get(ext, ("All files (*.*)",))
        target = self._window.create_file_dialog(
            _dialog_type("SAVE"),
            directory=os.path.join(os.path.expanduser("~"), "Downloads"),
            save_filename=safe_name,
            file_types=file_types,
        )
        if not target:
            return {"saved": False, "cancelled": True}
        target = target[0] if isinstance(target, (list, tuple)) else target
        if ext and not target.lower().endswith(ext):
            target += ext

        req = urllib.request.Request(f"http://{HOST}:{PORT}{url}")
        if auth_token:
            req.add_header("Authorization", f"Bearer {auth_token}")
        tmp = target + ".part"
        try:
            with urllib.request.urlopen(req, timeout=300) as r, open(tmp, "wb") as f:
                while True:
                    chunk = r.read(1024 * 256)
                    if not chunk:
                        break
                    f.write(chunk)
            os.replace(tmp, target)
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")[:300]
            return {"saved": False, "error": f"HTTP {e.code}: {detail}"}
        except OSError as e:
            return {"saved": False, "error": str(e)}
        finally:
            if os.path.exists(tmp):
                try:
                    os.remove(tmp)
                except OSError:
                    pass
        return {"saved": True, "path": target}

    def open_external_url(self, url):
        """Open http(s) URLs in the system browser (e.g. Azure AD sign-in when Conditional
        Access or Microsoft Authenticator MFA cannot complete inside WebView2)."""
        scheme = urllib.parse.urlparse(str(url)).scheme.lower()
        if scheme not in ("http", "https"):
            return False
        return bool(webbrowser.open(str(url), new=2))

    def reveal_path(self, path):
        """Show a saved report in Explorer."""
        if path and os.path.exists(path) and sys.platform == "win32":
            import subprocess
            subprocess.Popen(["explorer", "/select,", os.path.normpath(path)])
            return True
        return False


# ---------------------------------------------------------------------------
# Lifecycle
# ---------------------------------------------------------------------------

def on_closing():
    """Request cooperative cancellation of active jobs and stop the executors."""
    log.info("Window closing: cancelling active jobs and stopping executors")
    try:
        with flask_app.app_context():
            from backend.api.routes_pbix import shutdown_executors
            from backend.api.routes_service import SERVICE_EXECUTOR
            shutdown_executors(cancel_running=True)
            SERVICE_EXECUTOR.shutdown(wait=False, cancel_futures=True)
    except Exception as e:
        log.warning("Shutdown cleanup error: %s", e)


def main():
    recovered = recover_stale_jobs(flask_app.db_session_factory)
    if recovered:
        log.info("Startup recovery: marked %s orphaned job(s) as failed", recovered)

    server = ServerThread(flask_app, HOST, PORT)
    server.start()
    if not wait_for_server():
        log.error("Local API did not start on port %s", PORT)

    threading.Thread(target=check_for_updates, daemon=True, name="update-check").start()

    api = DesktopAPI()
    window = webview.create_window(
        f"{APP_NAME} {__version__}",
        f"{UI_ORIGIN}/?desktop=1",
        js_api=api,
        width=1440,
        height=900,
        min_size=(1024, 680),
        text_select=True,
    )
    api.set_window(window)
    window.events.closing += on_closing

    os.makedirs(Config.WEBVIEW_STORAGE, exist_ok=True)
    start_kwargs = {
        "private_mode": False,                 # keep Supabase session across restarts
        "storage_path": Config.WEBVIEW_STORAGE,
        "debug": os.getenv("PBI_QA_DEBUG", "").lower() in ("1", "true"),
    }
    if sys.platform == "win32":
        start_kwargs["gui"] = "edgechromium"
    webview.start(**start_kwargs)

    # Window closed: stop the server and let daemon threads exit with the process.
    try:
        server.shutdown()
    except Exception:
        pass
    # Running jobs were asked to cancel; give them a moment to record it, then exit.
    time.sleep(0.5)


def serve_only():
    """Debug aid: run the desktop-mode server without a window (python desktop.py --server-only)."""
    recovered = recover_stale_jobs(flask_app.db_session_factory)
    if recovered:
        log.info("Startup recovery: marked %s orphaned job(s) as failed", recovered)
    print(f"PBI QA Suite server-only mode on {UI_ORIGIN} (data: {Config.DATA_DIR})", flush=True)
    ServerThread(flask_app, HOST, PORT).run()


if __name__ == "__main__":
    if "--server-only" in sys.argv:
        serve_only()
    else:
        main()
