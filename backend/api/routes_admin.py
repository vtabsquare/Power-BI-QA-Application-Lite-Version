import os
import re
import json
import time
import uuid
from datetime import datetime
from functools import wraps

from flask import Blueprint, current_app, g, jsonify, request
from sqlalchemy.exc import IntegrityError

from backend.auth import LOCAL_DEV_USER_ID, require_auth
from backend.config import Config
from backend.models.admin import ADMIN_ROLES, ROLE_PERMISSIONS, AppSetting, AppUser, AuditLog
from backend.models.job import Job

admin_bp = Blueprint('admin', __name__, url_prefix='/api/admin')

PROCESS_STARTED = time.time()

# Defaults only. The live values are persisted in the app_settings table.
DEFAULT_SETTINGS = {
    "organization_name": "Enterprise Analytics QA",
    "retention_days": 30,
    "max_upload_mb": 200,
    "default_font_family": "Segoe UI",
    "pixel_diff_tolerance": 1.0,
    "dax_timeout_seconds": 120,
    "require_mobile_layout": True,
    "min_touch_target_px": 44,
    "multi_tenant_isolation": True,
    "auto_purge_enabled": True,
}


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _session():
    return current_app.db_session_factory()


def _user_email():
    return ((getattr(g, "user", None) or {}).get("email") or "").lower()


def _user_label():
    user = getattr(g, "user", None) or {}
    meta = user.get("user_metadata") or {}
    name = meta.get("full_name") or meta.get("name") or user.get("email") or g.user_id
    return f"{name} ({getattr(g, 'admin_role', 'Admin')})"


def is_admin_user(session=None):
    """Desktop: any signed-in user controls their own PC. Web Lite is shared, so only accounts
    with the admin role in Supabase app_metadata or listed in ADMIN_EMAILS are admins there."""
    user = getattr(g, "user", None) or {}
    if g.get("user_id") == LOCAL_DEV_USER_ID:
        g.admin_role = "Super Admin"
        return True

    app_role = str((user.get("app_metadata") or {}).get("role") or "").lower()
    if app_role in ("admin", "super_admin", "super admin"):
        g.admin_role = "Super Admin" if "super" in app_role else "Admin"
        return True

    email = _user_email()
    if email and email in Config.ADMIN_EMAILS:
        g.admin_role = "Super Admin"
        return True

    if not Config.DESKTOP_MODE:
        # app_users rows are self-registered on first visit, so they never grant web admin rights.
        g.admin_role = "BI Developer"
        return False

    if session is not None and email:
        row = session.query(AppUser).filter(AppUser.email == email).first()
        if row and row.status == "Active" and row.role:
            g.admin_role = row.role
            return True

    g.admin_role = "Admin"
    return True


def require_admin(view):
    """Must be applied *after* @require_auth. Everyone passes on desktop; Web Lite needs an admin,
    except on the views marked @own_data_allowed, which limit other users to their own files."""
    @wraps(view)
    def wrapped(*args, **kwargs):
        session = _session()
        try:
            g.is_admin = is_admin_user(session)
            _touch_current_user(session)
            if not g.is_admin and not getattr(view, "own_data_allowed", False):
                return jsonify({"error": "Administrator role required"}), 403
        finally:
            session.close()
        return view(*args, **kwargs)
    return wrapped


def own_data_allowed(view):
    view.own_data_allowed = True
    return view


def _touch_current_user(session):
    email = _user_email()
    if not email:
        return
    row = session.query(AppUser).filter(AppUser.email == email).first()
    if row is None:
        row = AppUser(id=str(g.user_id), email=email, name=email.split("@")[0],
                      role=getattr(g, "admin_role", "Admin"), status="Active")
        session.add(row)
    row.last_login = datetime.utcnow()
    try:
        session.commit()
    except IntegrityError:
        # The admin page loads several endpoints at once; another request registered this
        # user first. Keep that row and just record the login time.
        session.rollback()
        row = session.query(AppUser).filter(AppUser.email == email).first()
        if row is not None:
            row.last_login = datetime.utcnow()
            session.commit()


def record_audit(session, action, target, details, status="SUCCESS"):
    session.add(AuditLog(
        user_id=str(getattr(g, "user_id", "") or ""),
        user_label=_user_label(),
        action=action,
        target=target,
        ip_address=request.remote_addr or "127.0.0.1",
        status=status,
        details=details,
    ))
    session.commit()


def load_settings(session):
    settings = dict(DEFAULT_SETTINGS)
    for row in session.query(AppSetting).all():
        try:
            settings[row.key] = row.value
        except Exception:
            pass
    if not Config.DESKTOP_MODE:
        settings["max_upload_mb"] = Config.WEB_MAX_UPLOAD_MB  # fixed by the server environment
    return settings


def _coerce_setting(key, value):
    default = DEFAULT_SETTINGS[key]
    if isinstance(default, bool):
        if isinstance(value, str):
            return value.strip().lower() in ("1", "true", "yes", "on")
        return bool(value)
    if isinstance(default, int):
        return int(value)
    if isinstance(default, float):
        return float(value)
    return str(value)


JOB_ID_RE = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")


def _file_filter(session):
    """Returns allowed(path). None of the limits apply on desktop.

    Web Lite: files of running jobs are always left alone, and users who are not admins only
    see and delete files of their own jobs (every job file or folder carries the job id).
    """
    if Config.DESKTOP_MODE:
        return lambda path: True
    active = {i for (i,) in session.query(Job.id).filter(Job.status.in_(("queued", "running"))).all()}
    own = None if g.is_admin else {i for (i,) in session.query(Job.id).filter(Job.user_id == g.user_id).all()}

    def allowed(path):
        ids = set(JOB_ID_RE.findall(path))
        return not (ids & active) and (own is None or bool(ids & own))
    return allowed


def _calculate_dir_size_mb(path, allowed=lambda p: True):
    if not os.path.exists(path):
        return 0.0
    total = 0
    for root, _, files in os.walk(path):
        for f in files:
            if not allowed(os.path.relpath(os.path.join(root, f), path)):
                continue
            try:
                total += os.path.getsize(os.path.join(root, f))
            except OSError:
                pass
    return round(total / (1024 * 1024), 2)


def _count_files(path, allowed=lambda p: True):
    if not os.path.exists(path):
        return 0
    return sum(1 for root, _, files in os.walk(path) for f in files
               if allowed(os.path.relpath(os.path.join(root, f), path)))


def _storage_dirs():
    debug_dir = os.path.join(os.path.dirname(Config.REPORT_FOLDER), "debug")
    regression_dir = os.path.join(Config.REPORT_FOLDER, "regression")
    return Config.UPLOAD_FOLDER, Config.REPORT_FOLDER, debug_dir, regression_dir


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@admin_bp.route('/me', methods=['GET'])
@require_auth
def admin_me():
    """Lets the UI decide whether to show the admin portal."""
    session = _session()
    try:
        return jsonify({"is_admin": is_admin_user(session), "role": getattr(g, "admin_role", None)})
    finally:
        session.close()


@admin_bp.route('/overview', methods=['GET'])
@require_auth
@require_admin
@own_data_allowed
def get_admin_overview():
    """Returns admin telemetry, storage and health from real data."""
    session = _session()
    try:
        uploads_dir, reports_dir, debug_dir, _ = _storage_dirs()
        allowed = _file_filter(session)
        upload_mb = _calculate_dir_size_mb(uploads_dir, allowed)
        reports_mb = _calculate_dir_size_mb(reports_dir, allowed)
        debug_mb = _calculate_dir_size_mb(debug_dir, allowed)
        total_storage_mb = round(upload_mb + reports_mb + debug_mb, 2)
        total_files = _count_files(uploads_dir, allowed) + _count_files(reports_dir, allowed)

        jobs_q = session.query(Job)
        if not g.is_admin:
            jobs_q = jobs_q.filter(Job.user_id == g.user_id)
        total_jobs = jobs_q.count()
        completed = jobs_q.filter(Job.status == "complete").count()
        failed = jobs_q.filter(Job.status == "failed").count()
        active = jobs_q.filter(Job.status.in_(("queued", "running"))).count()

        cancelled = jobs_q.filter(Job.status == "cancelled").count()
        job_summary = {
            "total": total_jobs,
            "complete": completed,
            "failed": failed,
            "cancelled": cancelled,
            "queued_or_running": active,
        }

        max_quota_mb = 2048
        return jsonify({
            "status": "healthy",
            "is_admin": g.is_admin,
            "server_uptime_seconds": int(time.time() - PROCESS_STARTED),
            "active_workers": active,
            "total_users": session.query(AppUser).count() if g.is_admin else None,
            "total_jobs": total_jobs,
            "total_files_stored": total_files,
            "storage_breakdown": {
                "total_mb": total_storage_mb,
                "uploads_mb": upload_mb,
                "reports_mb": reports_mb,
                "debug_mb": debug_mb,
                "max_quota_mb": max_quota_mb,
                "percent_used": round((total_storage_mb / max_quota_mb) * 100, 1),
            },
            "job_summary": job_summary,
            "settings": load_settings(session) if g.is_admin else {},
        })
    finally:
        session.close()


@admin_bp.route('/users', methods=['GET', 'POST'])
@require_auth
@require_admin
def manage_users():
    """Lists or adds/updates users in the RBAC registry (persisted)."""
    session = _session()
    try:
        if request.method == 'POST':
            data = request.get_json() or {}
            email = (data.get("email") or "").strip().lower()
            if not email or "@" not in email:
                return jsonify({"error": "A valid email is required"}), 400
            role = data.get("role") or "BI Developer"
            if role not in ROLE_PERMISSIONS:
                return jsonify({"error": f"Unknown role '{role}'"}), 400

            row = session.query(AppUser).filter(AppUser.email == email).first()
            action = "USER_UPDATED" if row else "USER_CREATED"
            if row is None:
                row = AppUser(id=f"usr-{uuid.uuid4().hex[:12]}", email=email)
                session.add(row)
            row.name = data.get("name") or row.name or email.split("@")[0]
            row.role = role
            row.tenant = data.get("tenant") or row.tenant or ""
            row.status = data.get("status") or row.status or "Active"
            session.commit()
            record_audit(session, action, email, f"Assigned role: {role}")
            return jsonify({"success": True, "user": row.to_dict()})

        users = session.query(AppUser).order_by(AppUser.created_at.desc()).all()
        return jsonify({"users": [u.to_dict() for u in users]})
    finally:
        session.close()


@admin_bp.route('/audit-logs', methods=['GET'])
@require_auth
@require_admin
def get_audit_logs():
    """Returns timestamped security and activity audit logs (persisted)."""
    session = _session()
    try:
        limit = min(int(request.args.get("limit", 200)), 1000)
        logs = session.query(AuditLog).order_by(AuditLog.timestamp.desc()).limit(limit).all()
        return jsonify({"audit_logs": [l.to_dict() for l in logs]})
    finally:
        session.close()


@admin_bp.route('/storage/purge', methods=['POST'])
@require_auth
@require_admin
@own_data_allowed
def purge_storage():
    """Deletes temporary files and old uploads/reports/debug artifacts."""
    data = request.get_json() or {}
    try:
        days_old = max(0, int(data.get("days", 30)))
    except (TypeError, ValueError):
        return jsonify({"error": "days must be a whole number"}), 400

    target = str(data.get("target") or "all").strip().lower()
    uploads_dir, reports_dir, debug_dir, _ = _storage_dirs()
    target_map = {
        "all": (uploads_dir, reports_dir, debug_dir),
        "uploads": (uploads_dir,),
        "reports": (reports_dir,),
        "debug": (debug_dir,),
    }
    if target not in target_map:
        return jsonify({"error": "target must be one of: all, uploads, reports, debug"}), 400

    deleted_files = 0
    freed_bytes = 0
    errors = 0
    cutoff = time.time() - (days_old * 86400)
    session = _session()
    try:
        allowed = _file_filter(session)
    finally:
        session.close()

    for root_dir in target_map[target]:
        if not os.path.exists(root_dir):
            continue
        for current_root, dirs, files in os.walk(root_dir, topdown=False):
            for fname in files:
                fpath = os.path.join(current_root, fname)
                if not allowed(os.path.relpath(fpath, root_dir)):
                    continue
                try:
                    if os.path.isfile(fpath) and (days_old == 0 or os.path.getmtime(fpath) < cutoff):
                        fsize = os.path.getsize(fpath)
                        os.remove(fpath)
                        deleted_files += 1
                        freed_bytes += fsize
                except OSError as e:
                    errors += 1
                    print(f"Failed to delete {fpath}: {e}")
            for dname in dirs:
                dpath = os.path.join(current_root, dname)
                try:
                    if os.path.isdir(dpath) and not os.listdir(dpath):
                        os.rmdir(dpath)
                except OSError:
                    pass

    freed_mb = round(freed_bytes / (1024 * 1024), 2)
    session = _session()
    try:
        record_audit(
            session, "STORAGE_PURGED", f"{Config.DATA_DIR} ({target})",
            f"Purged {deleted_files} files ({target}) older than {days_old} days. Freed {freed_mb} MB. Errors: {errors}.",
            status="SUCCESS" if errors == 0 else "PARTIAL",
        )
    finally:
        session.close()

    return jsonify({
        "success": errors == 0,
        "target": target,
        "deleted_files_count": deleted_files,
        "freed_mb": freed_mb,
        "errors": errors,
        "message": f"Deleted {deleted_files} files from {target} older than {days_old} days (freed {freed_mb} MB)."
                   + (f" {errors} files could not be deleted." if errors else ""),
    })


@admin_bp.route('/settings', methods=['GET', 'PUT', 'POST'])
@require_auth
@require_admin
def handle_settings():
    """Retrieves or updates global QA rules and tolerances (persisted)."""
    session = _session()
    try:
        if request.method in ('PUT', 'POST'):
            data = request.get_json() or {}
            unknown = sorted(k for k in data if k not in DEFAULT_SETTINGS)
            if unknown:
                return jsonify({"error": f"Unknown setting(s): {', '.join(unknown)}"}), 400
            try:
                coerced = {k: _coerce_setting(k, v) for k, v in data.items()}
            except (TypeError, ValueError) as e:
                return jsonify({"error": f"Invalid setting value: {e}"}), 400

            for key, value in coerced.items():
                row = session.get(AppSetting, key)
                if row is None:
                    row = AppSetting(key=key)
                    session.add(row)
                row.value_json = json.dumps(value)
                row.updated_by = _user_email() or str(g.user_id)
            session.commit()
            record_audit(session, "SETTINGS_UPDATED", "Global Governance Settings",
                         f"Updated: {', '.join(sorted(coerced))}")
            return jsonify({"success": True, "settings": load_settings(session)})

        return jsonify({"settings": load_settings(session)})
    finally:
        session.close()
