"""
Two-way cloud sync of finished jobs to Supabase via PostgREST + Row-Level Security.

The desktop app never holds a database password. It talks to
    {SUPABASE_URL}/rest/v1/jobs and /rest/v1/rule_violations
with the public anon key plus the signed-in user's own Supabase JWT, so RLS limits every
read/write to rows where user_id = auth.uid(). Local SQLite stays the source of truth and
the offline fallback: a failed sync is recorded and retried on the next call.

The required tables/policies are in docs/supabase/desktop_sync_rls.sql.
"""
import datetime
import threading

import requests
from sqlalchemy import Column, DateTime, String, Text

from backend.auth import LOCAL_DEV_USER_ID
from backend.config import Config
from backend.models.job import Base, Job, RuleViolation

FINISHED = ("complete", "failed", "cancelled")
BATCH = 500
PAGE = 1000  # PostgREST default row cap
PULL_LIMIT = 50
_SYNC_LOCK = threading.Lock()  # two page loads must not push or pull the same job at once


class SyncState(Base):
    """Local-only bookkeeping (kept out of the jobs table so the shared schema is unchanged)."""
    __tablename__ = "sync_state"

    job_id = Column(String(36), primary_key=True)
    synced_at = Column(DateTime, nullable=True)
    last_error = Column(Text, nullable=True)
    attempted_at = Column(DateTime, nullable=True)


def sync_available(user_id, access_token):
    url = Config.SUPABASE_URL or ""
    return bool(
        Config.SUPABASE_SYNC_ENABLED
        and url and Config.SUPABASE_ANON_KEY and "your-project-ref" not in url
        and access_token and user_id
    )


def _iso(dt):
    return dt.replace(tzinfo=datetime.timezone.utc).isoformat() if dt else None


def _job_row(job):
    return {
        "id": job.id,
        "user_id": str(job.user_id),
        "method": job.method,
        "source": job.source,
        "status": job.status,
        "progress": job.progress,
        "current_step": (job.current_step or "")[:255],
        "started_at": _iso(job.started_at),
        "completed_at": _iso(job.completed_at),
        "summary_total": job.summary_total,
        "summary_passed": job.summary_passed,
        "summary_failed": job.summary_failed,
        "summary_warnings": job.summary_warnings,
        # Local file paths mean nothing in the cloud; reports stay on this PC.
        "report_pdf_path": None,
        "report_html_path": None,
        "layout_str": None,
        "excluded_counts_str": job.excluded_counts_str,
    }


def _violation_row(v):
    return {
        "job_id": v.job_id,
        "category": v.category,
        "target": (v.target or "")[:255],
        "status": v.status,
        "message": v.message,
        "suggested_fix": v.suggested_fix,
        "screenshot_url": None,
        "screenshot_note": v.screenshot_note,
        "page_name": v.page_name,
        "visual_id": v.visual_id,
        "visual_title": v.visual_title,
    }


def _push_job(job, violations, access_token):
    base = Config.SUPABASE_URL.rstrip("/") + "/rest/v1"
    headers = {
        "apikey": Config.SUPABASE_ANON_KEY,
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }
    def upsert_job(row):
        r = requests.post(
            f"{base}/jobs?on_conflict=id",
            headers={**headers, "Prefer": "resolution=merge-duplicates,return=minimal"},
            json=row, timeout=20,
        )
        if r.status_code not in (200, 201, 204):
            raise RuntimeError(f"jobs upsert HTTP {r.status_code}: {r.text[:200]}")

    # The other edition only fetches finished jobs, so the job stays "running" in the cloud until
    # all its findings are there. Otherwise it could be copied half-uploaded.
    upsert_job({**_job_row(job), "status": "running"})

    r = requests.delete(f"{base}/rule_violations?job_id=eq.{job.id}", headers=headers, timeout=20)
    if r.status_code not in (200, 204):
        raise RuntimeError(f"rule_violations delete HTTP {r.status_code}: {r.text[:200]}")

    rows = [_violation_row(v) for v in violations]
    for i in range(0, len(rows), BATCH):
        r = requests.post(
            f"{base}/rule_violations",
            headers={**headers, "Prefer": "return=minimal"},
            json=rows[i:i + BATCH], timeout=30,
        )
        if r.status_code not in (200, 201, 204):
            raise RuntimeError(f"rule_violations insert HTTP {r.status_code}: {r.text[:200]}")

    upsert_job(_job_row(job))


def sync_pending_jobs(session_factory, user_id, access_token, limit=20):
    """Push this user's finished, not-yet-synced jobs. Returns a summary dict."""
    if not sync_available(user_id, access_token):
        return {"enabled": False, "synced": 0, "failed": 0}

    session = session_factory()
    synced, failed, errors = 0, 0, []
    try:
        done_ids = {row.job_id for row in session.query(SyncState).filter(SyncState.synced_at.isnot(None)).all()}
        jobs = (
            session.query(Job)
            .filter(Job.user_id == user_id, Job.status.in_(FINISHED))
            .order_by(Job.started_at.desc())
            .all()
        )
        for job in [j for j in jobs if j.id not in done_ids][:limit]:
            state = session.get(SyncState, job.id) or SyncState(job_id=job.id)
            state.attempted_at = datetime.datetime.utcnow()
            try:
                violations = session.query(RuleViolation).filter(RuleViolation.job_id == job.id).all()
                _push_job(job, violations, access_token)
                state.synced_at = datetime.datetime.utcnow()
                state.last_error = None
                synced += 1
            except Exception as e:  # offline, RLS denied, schema missing...
                state.last_error = str(e)[:1000]
                failed += 1
                errors.append({"job_id": job.id, "error": state.last_error})
            session.merge(state)
            session.commit()
        return {"enabled": True, "synced": synced, "failed": failed, "errors": errors[:5]}
    finally:
        session.close()


def claim_local_jobs(session, user_id):
    """Give jobs recorded without a sign-in to the first account that signs in on this PC.

    Older desktop builds could not read their Supabase settings and stored every job under the
    placeholder user; without this those jobs would vanish from the history after signing in.
    """
    if not user_id or str(user_id) == LOCAL_DEV_USER_ID:
        return 0
    count = (session.query(Job).filter(Job.user_id == LOCAL_DEV_USER_ID)
             .update({Job.user_id: str(user_id)}, synchronize_session=False))
    if count:
        session.commit()
    return count


def _parse_ts(value):
    if not value:
        return None
    dt = datetime.datetime.fromisoformat(value.replace("Z", "+00:00"))
    return dt.astimezone(datetime.timezone.utc).replace(tzinfo=None) if dt.tzinfo else dt


JOB_FIELDS = ("id", "user_id", "method", "source", "status", "progress", "current_step", "started_at",
              "completed_at", "summary_total", "summary_passed", "summary_failed", "summary_warnings",
              "layout_str", "excluded_counts_str")
VIOLATION_FIELDS = ("job_id", "category", "target", "status", "message", "suggested_fix",
                    "screenshot_note", "page_name", "visual_id", "visual_title")


def _get_rows(path, params, access_token):
    r = requests.get(
        f"{Config.SUPABASE_URL.rstrip('/')}/rest/v1/{path}", params=params, timeout=30,
        headers={"apikey": Config.SUPABASE_ANON_KEY, "Authorization": f"Bearer {access_token}"},
    )
    if r.status_code not in (200, 206):
        raise RuntimeError(f"{path} read HTTP {r.status_code}: {r.text[:200]}")
    return r.json()


def pull_remote_jobs(session_factory, user_id, access_token, limit=PULL_LIMIT):
    """Copy this user's finished jobs that are only in the cloud into the local database."""
    if not sync_available(user_id, access_token):
        return {"pulled": 0}
    session = session_factory()
    pulled, errors = 0, []
    try:
        finished = f"in.({','.join(FINISHED)})"
        local_ids = {i for (i,) in session.query(Job.id).all()}
        missing, offset = [], 0
        while len(missing) < limit:
            page = _get_rows("jobs", {"select": "id", "user_id": f"eq.{user_id}", "status": finished,
                                      "order": "started_at.desc,id", "limit": PAGE, "offset": offset}, access_token)
            missing += [row["id"] for row in page if row["id"] not in local_ids]
            if len(page) < PAGE:
                break
            offset += PAGE

        for job_id in missing[:limit]:
            try:
                rows = _get_rows("jobs", {"select": ",".join(JOB_FIELDS), "id": f"eq.{job_id}"}, access_token)
                if not rows or str(rows[0]["user_id"]) != str(user_id):
                    continue
                row = {k: rows[0].get(k) for k in JOB_FIELDS}
                row["started_at"], row["completed_at"] = _parse_ts(row["started_at"]), _parse_ts(row["completed_at"])
                violations, start = [], 0
                while True:
                    page = _get_rows("rule_violations", {"select": ",".join(VIOLATION_FIELDS), "job_id": f"eq.{job_id}",
                                                         "order": "id", "limit": PAGE, "offset": start}, access_token)
                    violations += page
                    if len(page) < PAGE:
                        break
                    start += PAGE
                session.add(Job(**row))
                session.flush()
                session.bulk_save_objects([RuleViolation(**{k: v.get(k) for k in VIOLATION_FIELDS}) for v in violations])
                session.merge(SyncState(job_id=job_id, synced_at=datetime.datetime.utcnow()))
                session.commit()
                pulled += 1
            except Exception as e:
                session.rollback()
                errors.append({"job_id": job_id, "error": str(e)[:300]})
        return {"pulled": pulled, "pull_errors": errors[:5]}
    except Exception as e:  # offline, schema missing...
        return {"pulled": pulled, "pull_errors": [{"error": str(e)[:300]}]}
    finally:
        session.close()


def sync_user_jobs(session_factory, user_id, access_token):
    """Push local jobs, then fetch the ones run in the other edition."""
    if not sync_available(user_id, access_token):
        return {"enabled": False, "synced": 0, "failed": 0, "pulled": 0}
    with _SYNC_LOCK:
        if Config.DESKTOP_MODE:
            session = session_factory()
            try:
                claim_local_jobs(session, user_id)
            finally:
                session.close()
        result = sync_pending_jobs(session_factory, user_id, access_token)
        result.update(pull_remote_jobs(session_factory, user_id, access_token))
        return result
