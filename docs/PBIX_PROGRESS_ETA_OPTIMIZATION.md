# PBI QA Suite — Accurate ETA, Real-Time Progress & Large PBIX Processing Optimization

## 1. Objective
Fix inaccurate estimated time remaining (ETA), misleading progress indicators, and slow or opaque QA execution for large `.pbix` files in PBI QA Suite, while preserving existing QA rules, authentication, job history, and report schemas.

---

## 2. Verified Root Causes (Current Codebase Audit)

### A. Fake Client-Side Countdowns & Misleading Labels
- **`frontend/src/pages/PbixUpload.jsx` (lines 18–39, 102–113, 255–280):**
  - Hardcodes `const ESTIMATED_SECONDS = 30` and decrements `countdownSeconds` locally every 1s.
  - Even after `onUploadProgress` reaches `100%`, the UI continues displaying `"Uploading file & running QA test suite..."` and `"Est. 00:XXs left"` until `/api/pbix/upload` returns `job_id`.
- **`frontend/src/pages/JobStatus.jsx` (lines 14–28, 105–109):**
  - Starts a second independent hardcoded `const ESTIMATED_SECONDS = 30` countdown on mount.
  - Once `countdownSeconds` hits `0`, the badge unconditionally displays `"Finalizing Analysis..."` even when the backend is still at `30%` (`"Analyzing local formulas against naming standard conventions..."`).

### B. Coarse, Non-Granular Backend Progress
- **`backend/api/routes_pbix.py` (`run_pbix_analysis_job`, lines 38–350):**
  - Only emits coarse progress checkpoints: `0%` (queued) → `10%` (extracting PBIX) → `30%` (analyzing formulas) → `45%` (optional cloud/functional) → `90%` (compiling PDF/HTML) → `100%` (complete).
  - Between `30%` and `90%`, all M-query checks, DAX measure/column checks, `analyze_dataset`, `MobileLayoutAuditor`, `DaxPerformanceProfiler`, and fallback `PlaywrightFunctionalTester` run with **zero** DB progress updates—causing the UI to appear stuck at `30%` for large models.
  - `backend/models/job.py` (`Job`) lacks `stage`, `updated_at` / heartbeat, `eta_seconds`, and `cancelled` tracking.

### C. Large PBIX Processing Bottlenecks
- **`backend/core/pbix_parser.py`:**
  - `PBIXParser.parse()` loads the file via `pbixray.PBIXRay(self.file_path)` and then unconditionally re-opens the `.pbix` ZIP in `_manual_extraction()` (`zipfile.ZipFile`), decoding `Report/Layout` (UTF-16-LE) or compiling Fabric PBIR files in memory.
  - `check_unused_measures()` is executed in `PBIXParser.parse()`, and unused-measure scanning is duplicated via substring search in `DaxAnalyzer.analyze_dataset(layout_str=...)` (`backend/core/dax_analyzer.py`, lines 87–131).
  - `check_unused_measures()` and `check_unused_columns()` perform nested `O(M * N)` regex scans over measures, columns, and layout nodes.
- **`backend/api/routes_pbix.py` & `backend/core/report_builder.py`:**
  - `ReportBuilder.build_json()` regenerates `VisualRegressionEngine.generate_baseline_diff_suite()` (PIL image rendering + NumPy pixel diffing) **both** during job completion (`routes_pbix.py` line 331) **and** on every `GET /api/jobs/<job_id>/result` (`routes_jobs.py` line 73).
  - `JobStatus.jsx` polls every `2000ms` with no monotonic progress guard, no stall detection, and no backend-derived ETA or elapsed time.

---

## 3. Target Architecture & Implementation Plan

### Phase 1: Separate Upload Progress from QA Execution Progress
1. **Upload Stage (`PbixUpload.jsx`):**
   - Show `"Uploading PBIX file..."` with byte-level `uploadProgress` (`0–100%`) and upload throughput/ETA **only** while `axios.post('/api/pbix/upload')` is transferring bytes.
   - As soon as `uploadProgress === 100`, transition immediately to `"File received by server. Queuing QA job..."` and navigate to `/jobs/:jobId/status` upon `202 Accepted`.
2. **Explicit Backend Stages (`Job` / status payload):**
   - Standardize stages: `queued` → `extracting` → `auditing_queries` → `auditing_dax` → `auditing_layout` → `auditing_functional` → `finalizing` → `complete` | `failed` | `cancelled`.

### Phase 2: Real Backend Progress, Heartbeats & Monotonic Status
1. **Backend Status Contract (`GET /api/jobs/<job_id>/status`):**
   - Return:
     - `job_id`, `status`, `stage`, `progress` (monotonic `0..100`), `current_step`
     - `started_at`, `updated_at`, `completed_at`, `elapsed_seconds`
     - `eta_seconds` (`number | null`), `eta_status` (`"calculating" | "estimated" | "stalled" | "unavailable" | "complete"`)
     - `completed_units`, `total_units`, `is_stalled`
2. **Weighted / Unit-Based Progress (`routes_pbix.py`):**
   - Emit progress updates as discrete units complete:
     - `0–15%`: PBIX extraction & layout parsing
     - `15–55%`: M-query, DAX measure, and DAX column checks (update every N items / throttled to ≥ 1s)
     - `55–75%`: Dataset/layout checks (unused measures/columns, font consistency, visual alignment, mobile layout, DAX profiler)
     - `75–90%`: Functional / export checks (if enabled)
     - `90–100%`: Report compilation & DB persistence (`complete` only after `session.commit()` succeeds)
   - Update `updated_at` heartbeat on every phase transition and batch tick.

### Phase 3: Trustworthy Backend-Derived ETA
1. **Remove all hardcoded 30s timers** from `PbixUpload.jsx` and `JobStatus.jsx`.
2. **Backend ETA Calculation:**
   - Compute `elapsed_seconds = now - started_at`.
   - Use measured unit throughput (`remaining_units / smoothed_rate`) once `completed_units >= min_threshold` (e.g., after extraction + initial audit batch) and `elapsed_seconds >= 3`.
   - Smooth rate with an exponential moving average (EMA) across batches so early slow phases don't skew the estimate wildly.
   - If insufficient data (`eta_seconds is None`), return `eta_status: "calculating"` so the UI displays `"Calculating estimate…"`.
   - If `now - updated_at > STALL_THRESHOLD_SECONDS` (configurable, e.g., `45s`), set `is_stalled: true` and `eta_status: "stalled"`—never decrement a fake countdown.
   - On `complete`, stop timers/spinners and display `"Completed in <actual_duration>"`.

### Phase 4: Large PBIX Performance Optimizations
1. **Single-Pass Parsing & Pre-Indexed Lookups (`pbix_parser.py`):**
   - Avoid duplicate measure/layout scanning between `PBIXParser.parse()` and `DaxAnalyzer.analyze_dataset()`.
   - Pre-index layout field references (`Property`, `queryRef`, `displayName`, `Column`) once into sets/dicts instead of re-traversing the layout JSON per measure/column.
   - Pre-compile regex patterns or use Aho-Corasick / token-set matching for `check_unused_measures` and `check_unused_columns`.
2. **Eliminate Redundant Report Generation:**
   - Cache or avoid regenerating heavy PIL/NumPy `VisualRegressionEngine` images on every `/result` poll when not requested, or compute once and reuse.
3. **Bounded Concurrency & Resource Limits:**
   - Enforce `MAX_CONTENT_LENGTH` on Flask uploads using configured `max_upload_mb`.
   - Use bounded worker/thread pools (never unbounded threads) and clean up temporary uploaded/extracted files in `finally` blocks on completion, failure, or cancellation.

### Phase 5: Frontend Status, Stall, Cancel & Recovery (`JobStatus.jsx`)
- Guard `progress` monotonically (`Math.max(prev, data.progress)`).
- Display `stage` badge, `current_step`, backend `elapsed_seconds`, and backend `eta_seconds` (or `"Calculating estimate…"` / `"Possible stall — no progress for Xs"`).
- Support `POST /api/jobs/<job_id>/cancel` (cooperative cancellation flag checked between phases/batches) and clean error/retry UX on `failed` / `cancelled` states.
- Ensure browser refresh or reopening `/jobs/:jobId/status` restores exact backend state.

---

## 4. Verification & Acceptance Criteria
Test with representative small (`< 2 MB`), medium (`10–30 MB`), and large (`50–150 MB`) `.pbix` files and record:
1. Upload `0–100%` transitions cleanly to separate QA stage without `"Uploading..."` or `"Finalizing Analysis"` appearing prematurely.
2. Backend `progress`, `stage`, `elapsed_seconds`, and `eta_seconds` update monotonically and survive browser refresh.
3. Stall threshold triggers `"Possible stall"` state instead of a fake countdown.
4. `complete`, `failed`, and `cancelled` reach terminal states, persist results/cleanup resources, and stop spinners.
5. QA rule outputs (M-query, DAX, font, alignment, unused measures/columns) remain identical for the same `.pbix` inputs before and after optimization.
