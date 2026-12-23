import base64
import hashlib
import hmac
import json
import time
from functools import wraps

import requests
from flask import current_app, g, jsonify, request

from backend.config import Config

# Fixed identity used when Supabase is not configured (single-user local / desktop dev mode).
LOCAL_DEV_USER_ID = "00000000-0000-0000-0000-000000000000"

# Web-only demo account
DEMO_EMAIL = "vtabpublicuser@gmail.com"
DEMO_PASSWORD = "Vtab@123"
DEMO_USER_ID = "11111111-1111-4111-8111-111111111111"
DEMO_TOKEN_PREFIX = "pbi-demo."
DEMO_TOKEN_TTL_SECONDS = 24 * 3600


def _demo_signing_key():
    secret = (
        current_app.config.get("SECRET_KEY")
        or current_app.config.get("SUPABASE_ANON_KEY")
        or "pbi-qa-demo-fallback-key"
    )
    return hashlib.sha256(f"pbi-qa-demo:{secret}".encode("utf-8")).digest()


def create_demo_token():
    payload = json.dumps({
        "sub": DEMO_USER_ID,
        "email": DEMO_EMAIL,
        "exp": int(time.time()) + DEMO_TOKEN_TTL_SECONDS,
    }, separators=(",", ":")).encode("utf-8")
    b64 = base64.urlsafe_b64encode(payload).rstrip(b"=").decode("ascii")
    sig = hmac.new(_demo_signing_key(), b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{DEMO_TOKEN_PREFIX}{b64}.{sig}"


def verify_demo_token(token):
    if Config.DESKTOP_MODE or not token or not token.startswith(DEMO_TOKEN_PREFIX):
        return None
    body = token[len(DEMO_TOKEN_PREFIX):]
    if "." not in body:
        return None
    b64, sig = body.rsplit(".", 1)
    expected = hmac.new(_demo_signing_key(), b64.encode("ascii"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected):
        return None
    try:
        padded = b64 + "=" * (-len(b64) % 4)
        data = json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
        if data.get("sub") != DEMO_USER_ID or data.get("email") != DEMO_EMAIL:
            return None
        if int(data.get("exp", 0)) < int(time.time()):
            return None
        return data
    except Exception:
        return None


def get_client_ip():
    forwarded = request.headers.get("X-Forwarded-For", "")
    if forwarded:
        first = forwarded.split(",")[0].strip()
        if first:
            return first[:100]
    return (request.remote_addr or "unknown")[:100]


def require_auth(view):
    """Validate a Supabase access token (or web-only demo token) and expose its user id as g.user_id."""
    @wraps(view)
    def wrapped(*args, **kwargs):
        auth_header = request.headers.get("Authorization", "")
        token = auth_header.removeprefix("Bearer ").strip() if auth_header.startswith("Bearer ") else ""

        if token and not Config.DESKTOP_MODE:
            demo_claims = verify_demo_token(token)
            if demo_claims:
                g.user_id = DEMO_USER_ID
                g.user = {"id": DEMO_USER_ID, "email": DEMO_EMAIL, "is_demo": True}
                g.is_demo = True
                g.access_token = token
                return view(*args, **kwargs)

        supabase_url = current_app.config.get("SUPABASE_URL")
        anon_key = current_app.config.get("SUPABASE_ANON_KEY")
        
        # When Supabase is not configured (local dev, demo, or testing), bypass auth only if not required
        if not supabase_url or not anon_key or "your-project-ref" in supabase_url:
            if current_app.config.get("AUTH_REQUIRED") or (Config.DESKTOP_MODE and not current_app.config.get("TESTING")):
                return jsonify({"error": "Sign-in is not configured on this server."}), 503
            g.user_id = LOCAL_DEV_USER_ID
            g.user = {"id": g.user_id, "email": "local-dev@pbi-qa.local"}
            g.is_demo = False
            return view(*args, **kwargs)

        if not auth_header.startswith("Bearer "):
            return jsonify({"error": "Authentication required"}), 401

        try:
            response = requests.get(
                f"{supabase_url.rstrip('/')}/auth/v1/user",
                headers={"apikey": anon_key, "Authorization": f"Bearer {token}"},
                timeout=10,
            )
        except requests.RequestException:
            return jsonify({"error": "Authentication service is unavailable"}), 503

        if response.status_code != 200:
            return jsonify({"error": "Invalid or expired session"}), 401

        user = response.json()
        if not user.get("id"):
            return jsonify({"error": "Invalid authentication response"}), 401

        g.user_id = user["id"]
        g.user = user
        g.is_demo = (not Config.DESKTOP_MODE) and ((user.get("email") or "").strip().lower() == DEMO_EMAIL)
        g.access_token = token
        return view(*args, **kwargs)

    return wrapped
