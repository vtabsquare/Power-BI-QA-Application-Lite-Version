import json
import os
import threading
import time
import datetime
from backend.config import Config

STALL_THRESHOLD_SECONDS = int(os.getenv("QA_STALL_THRESHOLD_SECONDS", "45"))
HEARTBEAT_INTERVAL_SECONDS = 5.0

STAGE_LABELS = {
    "queued": "Queued",
    "extracting": "Preparing / Extracting PBIX",
    "auditing_queries": "Auditing Power Query (M)",
    "auditing_dax": "Auditing DAX Measures & Columns",
    "auditing_layout": "Auditing Layout, Mobile & Performance",
    "auditing_functional": "Running Functional & Export Checks",
    "finalizing": "Finalizing Results & Reports",
    "complete": "Completed",
    "failed": "Failed",
    "cancelled": "Cancelled",
}


class JobCancelledError(Exception):
    """Raised when a running QA job is cooperatively cancelled."""


def _debug_dir():
    d = os.path.join(os.path.dirname(Config.REPORT_FOLDER), "debug")
    os.makedirs(d, exist_ok=True)
    return d


def progress_file_path(job_id):
    return os.path.join(_debug_dir(), f"{job_id}_progress.json")


def cancel_flag_path(job_id):
    return os.path.join(_debug_dir(), f"{job_id}_cancel.flag")


def request_job_cancel(job_id):
    with open(cancel_flag_path(job_id), "w", encoding="utf-8") as f:
        f.write(str(time.time()))


def is_job_cancel_requested(job_id):
    return os.path.exists(cancel_flag_path(job_id))


def clear_job_cancel_flag(job_id):
    p = cancel_flag_path(job_id)
    if os.path.exists(p):
        try:
            os.remove(p)
        except OSError:
            pass


def read_job_progress_meta(job_id):
    p = progress_file_path(job_id)
    if not os.path.exists(p):
        return None
    try:
        with open(p, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return None


class JobProgressTracker:
    """
    Tracks monotonic job progress, stage transitions, background heartbeats,
    and progress-weighted smoothed ETA without hammering remote databases.
    """

    def __init__(self, job_id, session, job, file_write_interval=0.25):
        self.job_id = job_id
        self.session = session
        self.job = job
        self.file_write_interval = file_write_interval
        self.start_mono = time.monotonic()
        self.last_file_write = 0.0
        self.last_pct_time = self.start_mono
        self.last_pct = int(job.progress or 0)
        self.ema_pct_rate = None  # % per second
        self.progress = int(job.progress or 0)
        self.stage = "queued"
        self.completed_units = 0
        self.total_units = 0
        self.phase_timings = {}
        self._current_phase_start = self.start_mono
        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._heartbeat_thread = None
        self._write_meta(force_file=True)

    def start_heartbeat(self):
        if self._heartbeat_thread is not None:
            return

        def _beat():
            while not self._stop_event.wait(HEARTBEAT_INTERVAL_SECONDS):
                with self._lock:
                    if self.job.status in ("complete", "failed", "cancelled"):
                        break
                    self._write_meta(force_file=True)

        self._heartbeat_thread = threading.Thread(target=_beat, daemon=True, name=f"hb-{self.job_id[:8]}")
        self._heartbeat_thread.start()

    def stop_heartbeat(self):
        self._stop_event.set()
        if self._heartbeat_thread and self._heartbeat_thread.is_alive():
            self._heartbeat_thread.join(timeout=1.0)

    def check_cancelled(self):
        if is_job_cancel_requested(self.job_id):
            raise JobCancelledError("Job cancelled by user.")

    def _compute_eta(self, now_mono):
        if self.job.status in ("complete", "failed", "cancelled"):
            return 0 if self.job.status == "complete" else None, self.job.status

        elapsed = max(0.0, now_mono - self.start_mono)
        if self.progress >= 10 and elapsed >= 2.0:
            avg_rate = self.progress / elapsed
            if self.ema_pct_rate and self.ema_pct_rate > 0:
                effective_rate = min(self.ema_pct_rate, avg_rate)
            else:
                effective_rate = avg_rate
            if effective_rate > 0:
                remaining_pct = max(1, 100 - self.progress)
                return max(1, int(round(remaining_pct / effective_rate))), "estimated"

        return None, "calculating"

    def _write_meta(self, force_file=False):
        now_mono = time.monotonic()
        if not force_file and (now_mono - self.last_file_write < self.file_write_interval):
            return
        self.last_file_write = now_mono

        eta_seconds, eta_status = self._compute_eta(now_mono)
        payload = {
            "job_id": self.job_id,
            "status": self.job.status,
            "stage": self.stage,
            "stage_label": STAGE_LABELS.get(self.stage, self.stage.replace("_", " ").title()),
            "progress": self.progress,
            "current_step": self.job.current_step,
            "started_at": self.job.started_at.isoformat() if self.job.started_at else None,
            "updated_at": datetime.datetime.utcnow().isoformat() + "Z",
            "updated_epoch": time.time(),
            "elapsed_seconds": int(round(now_mono - self.start_mono)),
            "eta_seconds": eta_seconds,
            "eta_status": eta_status,
            "completed_units": self.completed_units,
            "total_units": self.total_units,
            "phase_timings": self.phase_timings,
        }
        tmp_path = progress_file_path(self.job_id) + ".tmp"
        try:
            with open(tmp_path, "w", encoding="utf-8") as f:
                json.dump(payload, f)
            os.replace(tmp_path, progress_file_path(self.job_id))
        except Exception:
            pass

    def update(self, stage=None, progress=None, current_step=None, completed_units=None, total_units=None, force=False, sync_db=False):
        self.check_cancelled()
        with self._lock:
            now_mono = time.monotonic()

            if stage and stage != self.stage:
                self.phase_timings[self.stage] = round(now_mono - self._current_phase_start, 3)
                self._current_phase_start = now_mono
                self.stage = stage
                force = True
                sync_db = True

            if total_units is not None:
                self.total_units = max(self.total_units, int(total_units))

            if completed_units is not None:
                self.completed_units = max(self.completed_units, int(completed_units))

            if progress is not None:
                clamped = max(0, min(99, int(progress)))
                if clamped > self.progress:
                    delta_p = clamped - self.last_pct
                    delta_t = now_mono - self.last_pct_time
                    if delta_p >= 2 and delta_t >= 0.3:
                        inst_rate = delta_p / delta_t
                        self.ema_pct_rate = inst_rate if self.ema_pct_rate is None else (0.35 * inst_rate + 0.65 * self.ema_pct_rate)
                        self.last_pct = clamped
                        self.last_pct_time = now_mono
                    self.progress = clamped
                    self.job.progress = self.progress

            if current_step is not None:
                self.job.current_step = current_step

            if sync_db:
                self.session.commit()

            self._write_meta(force_file=force)

    def finish(self, status, current_step):
        self.stop_heartbeat()
        with self._lock:
            now_mono = time.monotonic()
            self.phase_timings[self.stage] = round(now_mono - self._current_phase_start, 3)
            self.stage = status
            self.job.status = status
            if status == "complete":
                self.progress = 100
                self.job.progress = 100
                if self.total_units > 0:
                    self.completed_units = self.total_units
            self.job.current_step = current_step
            self.job.completed_at = datetime.datetime.utcnow()
            self.session.commit()
            self._write_meta(force_file=True)


def save_job_debug_json(job_id, suffix, data):
    """Best-effort write of per-job debug data (e.g. M queries used by the optional AI layer)."""
    path = os.path.join(_debug_dir(), f"{job_id}_{suffix}.json")
    try:
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f)
    except (OSError, TypeError, ValueError) as e:
        print(f"Could not save {suffix} debug data for job {job_id}: {e}")


def load_job_debug_json(job_id, suffix, default=None):
    """Read per-job debug data saved by save_job_debug_json; returns default if missing or unreadable."""
    path = os.path.join(_debug_dir(), f"{job_id}_{suffix}.json")
    if not os.path.exists(path):
        return default
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError) as e:
        print(f"Could not read {suffix} debug data for job {job_id}: {e}")
        return default
