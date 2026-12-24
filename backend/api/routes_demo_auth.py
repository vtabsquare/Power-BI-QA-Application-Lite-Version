"""Web-only Demo authentication and IP-based usage status."""
import hmac
from flask import Blueprint, current_app, g, jsonify, request

from backend.auth import (
    DEMO_EMAIL,
    DEMO_PASSWORD,
    DEMO_USER_ID,
    create_demo_token,
    get_client_ip,
    require_auth,
)
from backend.config import Config
from backend.models.job import DemoIpUsage

demo_auth_bp = Blueprint("demo_auth", __name__, url_prefix="/api/auth")


@demo_auth_bp.route("/demo-session", methods=["GET"])
def demo_session():
    """Issue a web-only demo session token automatically without a login form."""
    if Config.DESKTOP_MODE:
        return jsonify({"error": "Demo login is only available in the web version."}), 404

    token = create_demo_token()
    return jsonify({
        "access_token": token,
        "user": {
            "id": DEMO_USER_ID,
            "email": DEMO_EMAIL,
            "is_demo": True,
        },
    })


@demo_auth_bp.route("/demo-login", methods=["POST"])
def demo_login():
    """Authenticate the dedicated web-only demo user."""
    if Config.DESKTOP_MODE:
        return jsonify({"error": "Demo login is only available in the web version."}), 404

    data = request.get_json(silent=True) or {}
    email = str(data.get("email") or "").strip().lower()
    password = str(data.get("password") or "")

    if not hmac.compare_digest(email, DEMO_EMAIL) or not hmac.compare_digest(password, DEMO_PASSWORD):
        return jsonify({"error": "Invalid login credentials"}), 401

    token = create_demo_token()
    return jsonify({
        "access_token": token,
        "user": {
            "id": DEMO_USER_ID,
            "email": DEMO_EMAIL,
            "is_demo": True,
        },
    })


@demo_auth_bp.route("/demo-status", methods=["GET"])
@require_auth
def demo_status():
    """Return whether the current user is in demo mode and whether this IP has used its 1 upload."""
    is_demo = (not Config.DESKTOP_MODE) and bool(getattr(g, "is_demo", False))
    if not is_demo:
        return jsonify({"is_demo": False, "upload_used": False, "remaining_uploads": None})

    if Config.DEMO_ALLOW_MULTIPLE_UPLOADS:
        return jsonify({"is_demo": True, "upload_used": False, "remaining_uploads": None})

    client_ip = get_client_ip()
    session = current_app.db_session_factory()
    try:
        used = session.query(DemoIpUsage).filter(DemoIpUsage.ip_address == client_ip).first() is not None
    finally:
        session.close()

    return jsonify({
        "is_demo": True,
        "upload_used": used,
        "remaining_uploads": 0 if used else 1,
    })
