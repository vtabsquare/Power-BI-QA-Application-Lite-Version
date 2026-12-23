"""
Centralized sign-in: the desktop app signs in through the web app in the system browser.

    desktop UI      POST /api/auth/desktop/start      -> one-time state + PKCE challenge
    system browser  {WEB_APP_URL}/desktop-login       -> user signs in on the web page
    web page        POST /api/auth/desktop/authorize  -> web server parks the new session, returns a code
    system browser  http://127.0.0.1:<port>/api/auth/desktop/callback?code&state   (this PC only)
    desktop server  POST {WEB_APP_URL}/api/auth/desktop/token  {code, code_verifier} -> session
    desktop UI      POST /api/auth/desktop/status     -> collects the session once

The code travels through the user's own loopback address and is useless without the verifier,
which never leaves the desktop process. This is the usual native-app flow (RFC 8252 + PKCE): a
sign-in link sent by somebody else cannot deliver the session to them. Sessions are only kept in
memory, for seconds, which needs a single web server process (gunicorn --workers 1).
"""
import base64
import hashlib
import hmac
import html
import re
import secrets
import threading
import time
from urllib.parse import urlencode, urlsplit

import requests
from flask import Blueprint, current_app, g, jsonify, request

from backend.auth import LOCAL_DEV_USER_ID, require_auth
from backend.config import Config

desktop_auth_bp = Blueprint("desktop_auth", __name__, url_prefix="/api/auth/desktop")

CODE_TTL_SECONDS = 120
LOGIN_TTL_SECONDS = 600
MAX_ENTRIES = 1000
CHALLENGE_RE = re.compile(r"^[A-Za-z0-9_-]{43}$")
LOOPBACK_HOSTS = ("127.0.0.1", "localhost")

_LOCK = threading.Lock()
_CODES = {}   # web side:     code -> {challenge, session, ts}
_LOGINS = {}  # desktop side: login_id -> {state, verifier, status, session, error, ts}


def _prune(store, ttl):
    now = time.time()
    for key in [k for k, v in store.items() if now - v["ts"] > ttl]:
        store.pop(key, None)
    while len(store) >= MAX_ENTRIES:
        store.pop(min(store, key=lambda k: store[k]["ts"]))


def _challenge_for(verifier):
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()


def _no_store(response):
    response.headers["Cache-Control"] = "no-store"
    return response


def _desktop_only():
    """These endpoints exist only on the user's own PC, reached by a loopback host name."""
    if not Config.DESKTOP_MODE:
        return jsonify({"error": "Only available in the desktop app."}), 404
    if (urlsplit(f"//{request.host}").hostname or "") not in LOOPBACK_HOSTS:
        return jsonify({"error": "Forbidden"}), 403
    return None


# ---------------------------------------------------------------------------
# Web app side
# ---------------------------------------------------------------------------

@desktop_auth_bp.route("/authorize", methods=["POST"])
@require_auth
def authorize():
    """Called by the web sign-in page with the session it just created for the desktop app."""
    if Config.DESKTOP_MODE:
        return jsonify({"error": "Only available in the web app."}), 404
    if g.user_id == LOCAL_DEV_USER_ID:
        return jsonify({"error": "Sign-in is not configured on this server."}), 503
    data = request.get_json(silent=True) or {}
    challenge, refresh_token = str(data.get("challenge") or ""), data.get("refresh_token")
    if not CHALLENGE_RE.match(challenge) or not isinstance(refresh_token, str) or not refresh_token:
        return jsonify({"error": "Invalid desktop sign-in request."}), 400
    code = secrets.token_urlsafe(32)
    with _LOCK:
        _prune(_CODES, CODE_TTL_SECONDS)
        _CODES[code] = {
            "challenge": challenge,
            "session": {"access_token": g.access_token, "refresh_token": refresh_token},
            "ts": time.time(),
        }
    return _no_store(jsonify({"code": code}))


@desktop_auth_bp.route("/token", methods=["POST"])
def token():
    """Called by the desktop server. One use per code, right or wrong verifier."""
    if Config.DESKTOP_MODE:
        return jsonify({"error": "Only available in the web app."}), 404
    data = request.get_json(silent=True) or {}
    with _LOCK:
        _prune(_CODES, CODE_TTL_SECONDS)
        entry = _CODES.pop(str(data.get("code") or ""), None)
    verifier = str(data.get("code_verifier") or "")
    if entry is None or not hmac.compare_digest(_challenge_for(verifier), entry["challenge"]):
        return jsonify({"error": "This sign-in code is invalid or has expired."}), 400
    return _no_store(jsonify(entry["session"]))


# ---------------------------------------------------------------------------
# Desktop app side
# ---------------------------------------------------------------------------

@desktop_auth_bp.route("/start", methods=["POST"])
def start():
    denied = _desktop_only()
    if denied:
        return denied
    if not Config.WEB_APP_URL:
        return jsonify({"error": "WEB_APP_URL is not configured."}), 409
    login_id, state, verifier = (secrets.token_urlsafe(32) for _ in range(3))
    with _LOCK:
        _prune(_LOGINS, LOGIN_TTL_SECONDS)
        _LOGINS[login_id] = {"state": state, "verifier": verifier, "status": "pending", "ts": time.time()}
    port = urlsplit(current_app.config["LOCAL_BASE_URL"]).port
    query = urlencode({"port": port, "state": state, "challenge": _challenge_for(verifier)})
    return _no_store(jsonify({"login_id": login_id, "url": f"{Config.WEB_APP_URL}/desktop-login?{query}"}))


@desktop_auth_bp.route("/status", methods=["POST"])
def status():
    """Polled by the desktop window, the only holder of login_id. Hands the session over once."""
    denied = _desktop_only()
    if denied:
        return denied
    login_id = str((request.get_json(silent=True) or {}).get("login_id") or "")
    with _LOCK:
        _prune(_LOGINS, LOGIN_TTL_SECONDS)
        entry = _LOGINS.get(login_id)
        if entry is None:
            return jsonify({"status": "expired"})
        if entry["status"] in ("complete", "error"):
            _LOGINS.pop(login_id)
    body = {"status": "pending" if entry["status"] == "exchanging" else entry["status"]}
    if entry["status"] == "complete":
        body["session"] = entry["session"]
    elif entry["status"] == "error":
        body["error"] = entry["error"]
    return _no_store(jsonify(body))


@desktop_auth_bp.route("/cancel", methods=["POST"])
def cancel():
    denied = _desktop_only()
    if denied:
        return denied
    with _LOCK:
        _LOGINS.pop(str((request.get_json(silent=True) or {}).get("login_id") or ""), None)
    return jsonify({"status": "cancelled"})


def _exchange(code, verifier):
    """Swap the code for the session at the web app, then check it against Supabase ourselves."""
    r = requests.post(f"{Config.WEB_APP_URL}/api/auth/desktop/token",
                      json={"code": code, "code_verifier": verifier}, timeout=60)
    if r.status_code != 200:
        raise ValueError("The web app did not accept this sign-in. Please try again.")
    session = r.json()
    url, key = current_app.config.get("SUPABASE_URL"), current_app.config.get("SUPABASE_ANON_KEY")
    check = requests.get(f"{(url or '').rstrip('/')}/auth/v1/user", timeout=20,
                         headers={"apikey": key or "", "Authorization": f"Bearer {session['access_token']}"})
    if check.status_code != 200:
        raise ValueError("Your account could not be verified online. Please try again.")
    return session


@desktop_auth_bp.route("/callback", methods=["GET"])
def callback():
    """The system browser lands here, on the user's own PC, after signing in on the web app."""
    denied = _desktop_only()
    if denied:
        return denied
    state, code = request.args.get("state", ""), request.args.get("code", "")
    with _LOCK:
        _prune(_LOGINS, LOGIN_TTL_SECONDS)
        entry = next((e for e in _LOGINS.values()
                      if e["status"] == "pending" and state and hmac.compare_digest(e["state"].encode(), state.encode())), None)
        if entry:
            entry["status"] = "exchanging"
    if entry is None:
        return _page(False, "This sign-in link has expired or was already used.",
                     "Go back to the PBI QA Suite desktop app and click Log in again."), 400
    try:
        session = _exchange(code, entry["verifier"])
    except (requests.RequestException, KeyError, ValueError) as e:
        message = str(e) if type(e) is ValueError else "The web app could not be reached. Check your internet connection and try again."
        with _LOCK:
            entry.update(status="error", error=message)
        return _page(False, "Login was not completed.", message), 502
    with _LOCK:
        entry.update(status="complete", session=session)
    return _page(True, "Login successful", "You can go back to the PBI QA Suite desktop app now. You may close this tab.")


def _page(ok, title, text):
    color, mark = ("#059669", "&#10003;") if ok else ("#e11d48", "!")
    return _no_store(current_app.make_response(f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>{html.escape(title)} - PBI QA Suite</title>
<style>
body{{margin:0;min-height:100vh;display:grid;place-items:center;background:linear-gradient(135deg,#f8fafc,#eef2ff,#f0f9ff);font-family:"Segoe UI",sans-serif;color:#0f172a}}
main{{max-width:420px;margin:16px;padding:40px;border-radius:24px;background:#fff;box-shadow:0 20px 45px rgba(30,27,75,.12);text-align:center}}
.mark{{width:64px;height:64px;margin:0 auto 20px;border-radius:50%;display:grid;place-items:center;background:{color};color:#fff;font-size:32px;font-weight:700}}
.brand{{font-size:11px;font-weight:700;letter-spacing:.18em;color:#4f46e5}}h1{{font-size:24px;margin:8px 0}}p{{font-size:14px;line-height:1.6;color:#475569;margin:0}}
</style></head><body><main><div class="mark">{mark}</div><div class="brand">VTAB SQUARE &middot; PBI QA SUITE</div>
<h1>{html.escape(title)}</h1><p>{html.escape(text)}</p></main></body></html>"""))
