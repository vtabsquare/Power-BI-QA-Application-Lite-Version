import os
import re
import sys
import secrets
from pathlib import Path
from dotenv import load_dotenv

# ---------------------------------------------------------------------------
# Path resolution
#
# Read-only bundled assets (frontend/dist, rules_config.json, core/sample_models)
# come from the PyInstaller bundle (sys._MEIPASS) when frozen, otherwise from the
# source tree. Writable data (uploads, reports, debug, SQLite DB, webview profile)
# lives in %LOCALAPPDATA%\PBI-QA-Suite\ in desktop mode, never next to the code.
# ---------------------------------------------------------------------------

BASE_DIR = Path(__file__).resolve().parent          # backend/ in the source tree
FROZEN = bool(getattr(sys, "frozen", False))

if FROZEN:
    _BUNDLE_ROOT = Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent))
    BUNDLE_DIR = _BUNDLE_ROOT / "backend"
    FRONTEND_DIST = _BUNDLE_ROOT / "frontend" / "dist"
else:
    BUNDLE_DIR = BASE_DIR
    FRONTEND_DIST = Path(os.getenv("PBI_QA_FRONTEND_DIST") or (BASE_DIR.parent / "frontend" / "dist"))

# Desktop mode: the packaged .exe, or `python desktop.py` (which sets PBI_QA_DESKTOP=1).
DESKTOP_MODE = FROZEN or os.getenv("PBI_QA_DESKTOP", "").lower() in ("1", "true", "yes")


def _local_appdata_dir():
    root = os.getenv("LOCALAPPDATA") or os.path.join(Path.home(), "AppData", "Local")
    return Path(root) / "PBI-QA-Suite"


if DESKTOP_MODE:
    DATA_DIR = Path(os.getenv("PBI_QA_DATA_DIR") or _local_appdata_dir())
else:
    DATA_DIR = Path(os.getenv("PBI_QA_DATA_DIR") or (BASE_DIR / "storage"))

# Environment files: a per-user config in the AppData folder (desktop), then the
# source-tree backend/.env for developers. A packaged build never ships a .env.
# load_dotenv never overrides variables that are already set.
load_dotenv(dotenv_path=DATA_DIR / ".env")
if not FROZEN:
    load_dotenv(dotenv_path=BASE_DIR / ".env")

# Public, non-secret build defaults (Supabase URL + anon key, update manifest URL, version)
# written by packaging/build_desktop.ps1 (Windows PowerShell adds a BOM, hence utf-8-sig). Secrets are never written to this file.
_BUILD_CONFIG = BUNDLE_DIR / "build_config.json"
if _BUILD_CONFIG.exists():
    try:
        import json as _json
        for _k, _v in _json.loads(_BUILD_CONFIG.read_text(encoding="utf-8-sig")).items():
            if isinstance(_v, (str, int, float)) and _v != "":
                os.environ.setdefault(str(_k), str(_v))
    except Exception as _e:  # pragma: no cover - defensive
        print(f"Ignoring unreadable build_config.json: {_e}")


def _normalize_db_url(url):
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql+psycopg://", 1)
    if url.startswith("postgresql://"):
        return url.replace("postgresql://", "postgresql+psycopg://", 1)
    return url


def _public_url(name):
    """An optional https link (http only for this PC); anything else is treated as not set."""
    value = os.getenv(name, "").strip().rstrip("/")
    local = re.match(r"^http://(localhost|127\.0\.0\.1)(:\d+)?(/|$)", value, re.I)
    return value if local or value.lower().startswith("https://") else ""


class Config:
    FROZEN = FROZEN
    DESKTOP_MODE = DESKTOP_MODE
    BUNDLE_DIR = str(BUNDLE_DIR)
    FRONTEND_DIST = str(FRONTEND_DIST)
    DATA_DIR = str(DATA_DIR)
    EDITION = "desktop_heavy" if DESKTOP_MODE else "web_lite"
    RULES_CONFIG_PATH = os.path.join(BUNDLE_DIR, "rules_config.json")
    SAMPLE_MODELS_DIR = os.path.join(BUNDLE_DIR, "core", "sample_models")

    # Only used to sign Flask cookies, which the API does not rely on. Never hard-code it.
    SECRET_KEY = os.getenv("SECRET_KEY") or secrets.token_hex(32)

    # Database
    # Desktop builds always use the local SQLite file. A raw Postgres DATABASE_URL carries a
    # database password and must never be needed by (or bundled into) a distributed .exe;
    # cloud sync goes through Supabase PostgREST + RLS with the user's own JWT instead.
    if DESKTOP_MODE:
        DATABASE_URL = "sqlite:///" + os.path.join(DATA_DIR, "pbi_qa.db").replace("\\", "/")
    else:
        DATABASE_URL = _normalize_db_url(os.getenv("DATABASE_URL", f"sqlite:///{(BASE_DIR / 'pbi_qa.db').as_posix()}"))

    # Upload limits: Web Lite only takes small files so a cloud container cannot run out of memory.
    WEB_MAX_UPLOAD_MB = int(os.getenv("WEB_MAX_UPLOAD_MB", "25"))
    MAX_UPLOAD_MB = int(os.getenv("MAX_UPLOAD_MB", "200")) if DESKTOP_MODE else WEB_MAX_UPLOAD_MB
    # Whole-request cap enforced by Flask; the web value leaves room for the multipart envelope.
    MAX_CONTENT_LENGTH = (MAX_UPLOAD_MB + (0 if DESKTOP_MODE else 1)) * 1024 * 1024
    QA_MAX_WORKERS = max(1, int(os.getenv("QA_MAX_WORKERS", "2" if DESKTOP_MODE else "1")))

    # Cross-edition links. WEB_APP_URL also turns on browser sign-in for the desktop app.
    DESKTOP_DOWNLOAD_URL = _public_url("DESKTOP_DOWNLOAD_URL")
    WEB_APP_URL = _public_url("WEB_APP_URL")

    # Demo mode: enforce 1 PBIX upload per IP by default (set to "true" only for testing)
    DEMO_ALLOW_MULTIPLE_UPLOADS = os.getenv("DEMO_ALLOW_MULTIPLE_UPLOADS", "false").lower() in ("1", "true", "yes")
    DEMO_ONLY = (not DESKTOP_MODE) and os.getenv("DEMO_ONLY", "false").lower() in ("1", "true", "yes")

    # Refuse API calls instead of running without sign-in when Supabase is not configured.
    # Desktop builds always require web credentials and never allow unauthenticated local bypass.
    AUTH_REQUIRED = DESKTOP_MODE or os.getenv("AUTH_REQUIRED", "false").lower() in ("1", "true", "yes")

    # Supabase Auth (the anon key is public; never use the service-role key here)
    SUPABASE_URL = os.getenv("SUPABASE_URL", "")
    SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "")
    # Two-way job sync with Supabase via PostgREST (RLS, user JWT). Only for a local SQLite
    # database: when DATABASE_URL is Postgres the web app already reads and writes the shared
    # tables directly, and syncing on top would blank the report paths and layout of its own rows.
    SUPABASE_SYNC_ENABLED = (
        os.getenv("SUPABASE_SYNC_ENABLED", "true").lower() in ("1", "true", "yes")
        and DATABASE_URL.startswith("sqlite")
    )

    # Writable directories
    UPLOAD_FOLDER = os.getenv("UPLOAD_FOLDER", os.path.join(DATA_DIR, "uploads"))
    REPORT_FOLDER = os.getenv("REPORT_FOLDER", os.path.join(DATA_DIR, "reports"))
    DEBUG_FOLDER = os.path.join(os.path.dirname(REPORT_FOLDER), "debug")
    WEBVIEW_STORAGE = os.path.join(DATA_DIR, "webview_data")

    for _d in (DATA_DIR, UPLOAD_FOLDER, REPORT_FOLDER, DEBUG_FOLDER):
        os.makedirs(_d, exist_ok=True)

    # Azure AD / Entra ID Configs
    CLIENT_ID = os.getenv("CLIENT_ID", "")
    CLIENT_SECRET = os.getenv("CLIENT_SECRET", "")
    TENANT_ID = os.getenv("TENANT_ID", "")

    # If client configurations are missing, default to mock mode for live Power BI service
    MOCK_SERVICE = os.getenv("MOCK_SERVICE", "true").lower() in ("true", "1", "yes") or not (CLIENT_ID and CLIENT_SECRET)

    # Admin role: Supabase app_metadata.role (only settable server-side) or an explicit allow-list.
    ADMIN_EMAILS = [e.strip().lower() for e in os.getenv("ADMIN_EMAILS", "").split(",") if e.strip()]

    # Optional AI layer (Phase 4). Off unless a key is configured.
    GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
    GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
    AI_FEATURES_ENABLED = os.getenv("AI_FEATURES_ENABLED", "true").lower() in ("1", "true", "yes") and bool(GEMINI_API_KEY)

    # Release manifest for desktop update notifications (optional).
    UPDATE_MANIFEST_URL = os.getenv("UPDATE_MANIFEST_URL", "")
