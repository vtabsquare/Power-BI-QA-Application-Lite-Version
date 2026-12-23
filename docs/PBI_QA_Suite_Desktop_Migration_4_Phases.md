# PBI QA Suite — Hybrid Windows Desktop Migration (4-Phase Execution Plan)

> **Instructions for AI / Developer Assistant (Claude):**
> Execute this migration in **4 sequential phases** inside the `PowerBI-QATesting-Application` repository. Complete and verify all items in the current phase before moving to the next. Preserve existing QA rules, Supabase Auth, and API contracts unless explicitly modified below.

---

## Context & Objective

- **Problem:** On Render Free Tier (`512 MB RAM`, `gunicorn --workers 2`), `PBIXParser.parse()` loads VertiPaq DataModels via `pbixray`, triggering OS `SIGKILL` OOM crashes at ~10% and leaving PostgreSQL `jobs` rows stuck at `running` (1–2 hr hangs). Process-local globals also diverge across 2 Gunicorn workers.
- **Target Architecture:** **Hybrid Windows Desktop App** (`PyWebView` with Edge WebView2 + single-process local Flask daemon on `127.0.0.1:<port>` + `%LOCALAPPDATA%\PBI-QA-Suite\` storage + Supabase Cloud Auth & Sync).
- **Expected Outcome:** 3–15 second local `.pbix` execution using PC RAM (8–16+ GB), zero cloud OOM crashes, and ~90%+ reuse of the existing React + Flask codebase.

---

## Phase 1: Core Bug Fixes, Parity & Deduplication

**Goal:** Fix existing runtime bugs, remove duplicate scans, and align Service mode (`routes_service.py`) with PBIX mode (`routes_pbix.py`) before wrapping in Desktop.

### Tasks
1. **Fix Broken Excel Export (`backend/api/routes_jobs.py`)**
   - Add missing `import io` and `import pandas as pd` so `GET /api/reports/<job_id>/excel` (`download_excel`) no longer raises `NameError`.
   - Ensure `get_job_result` passes measure context cleanly or relies on cached DAX profile without falling back to hardcoded sample measures when real measures exist.
2. **Service Job Tracker Parity (`backend/api/routes_service.py`)**
   - Replace unbounded `threading.Thread` in `service_test()` with a bounded `ThreadPoolExecutor`.
   - Wire `JobProgressTracker` (`backend/core/job_progress.py`) into `run_service_analysis_job()` for heartbeats, EMA-smoothed ETA, monotonic progress, and cooperative cancellation.
3. **Deduplicate Unused-Measure Scanning (`backend/core/pbix_parser.py` & `backend/core/dax_analyzer.py`)**
   - Avoid running both `check_unused_measures()` in `PBIXParser` and the duplicate substring scan in `DaxAnalyzer.analyze_dataset()`. Keep the layout-aware graph check in `PBIXParser` as the single source of truth.
4. **Fix Real-Mode Playwright & Live Fallback Honesty (`backend/core/functional_tests.py` & `backend/core/powerbi_api_client.py`)**
   - Remove the hardcoded `http://localhost:5000/api/reports/embed-harness` URL in `PlaywrightFunctionalTester._run_real_tests()`; accept dynamic `base_url` / port.
   - Pass `tokenType=0` for AAD tokens where required by the embed harness.
   - Configure Playwright to launch Windows's built-in Microsoft Edge (`p.chromium.launch(channel="msedge", headless=True)`).
   - Stop `_run_real_tests()` from silently catching errors and returning `_run_mock_tests()` passes. Surface explicit browser/embed failures.
   - In `PowerBIAPIClient.download_report_pbix()`, do not silently audit `sample_models/default_report.pbix` when live `/Export` fails; surface an explicit warning/error.
5. **Admin & Frontend Cleanups**
   - `backend/api/routes_admin.py`: Enforce admin role checks beyond basic `@require_auth`, and persist settings/audit logs to DB rather than process-local globals.
   - `frontend/src/pages/AdminPortal.jsx`: Remove the dead `fetchData()` / `async_fetch()` function and stop `catch` blocks from faking success on API errors.
   - `frontend/src/pages/History.jsx`: Add `cancelled` status badge styling and filter option.
   - `frontend/src/pages/ReportView.jsx`: Include `dax_performance`, `mobile_layout`, and `visual_regression` in `allCategoriesList` for the overview chart.

### Phase 1 Acceptance Criteria
- `python -m pytest -v backend/tests` passes with zero failures.
- `python backend/verify_backend.py` exits `0`.
- `GET /api/reports/<job_id>/excel` downloads a valid `.xlsx` workbook.
- `cd frontend && npm run build` succeeds.

---

## Phase 2: PyWebView Desktop Shell & Local AppData Paths

**Goal:** Package the local Flask backend and built React UI inside a native Windows PyWebView window with persistent storage, native file dialogs, and clean lifecycle management.

### Tasks
1. **Create Desktop Entrypoint (`desktop.py` at repo root)**
   - Bind Flask on `127.0.0.1:5000` (with fallback to a free ephemeral port if 5000 is occupied) and run it in a background daemon thread (`use_reloader=False`).
   - Run **startup stale-job recovery**: mark any orphaned local `running` / `queued` jobs in DB as `failed` (`"Interrupted by application close"`).
   - Create a `DesktopAPI` class exposed via PyWebView `js_api` with:
     - `select_pbix_file()` → native Windows open-file dialog (`*.pbix`).
     - `save_report_file(url, default_filename)` → native Windows Save As dialog (`webview.SAVE_DIALOG`) to write PDF/Excel bytes directly to disk.
     - `open_external_url(url)` → `webbrowser.open(url)` for system-browser Azure AD / Microsoft Authenticator login when Conditional Access blocks WebView2.
   - Launch `webview.create_window(...)` and `webview.start(private_mode=False, storage_path=...)` pointing to `%LOCALAPPDATA%\PBI-QA-Suite\webview_data` so Supabase sessions persist across restarts.
   - Hook window `closing` event to request cancellation on active jobs and shut down `PBIX_EXECUTOR`.
2. **Writable AppData & PyInstaller Asset Paths (`backend/config.py`)**
   - Resolve read-only bundled assets (`frontend/dist`, `rules_config.json`, `core/sample_models`) via `sys._MEIPASS` when frozen (`getattr(sys, "frozen", False)`).
   - Route all writable directories (`uploads/`, `reports/`, `debug/`, `pbi_qa.db`) to `%LOCALAPPDATA%\PBI-QA-Suite\`.
3. **Serve Built React App from Flask (`backend/app.py`)**
   - Serve static files from `frontend/dist` and add an SPA catch-all route returning `index.html` for non-`/api/*` paths.
4. **Desktop-Aware Frontend Hooks (`frontend/src/pages/PbixUpload.jsx` & `frontend/src/lib/downloads.js`)**
   - In `PbixUpload.jsx`, detect `window.pywebview?.api` to support direct local `.pbix` path submission (staging/reading directly from disk without HTTP multipart upload lag, while keeping drag-and-drop functional).
   - In `downloads.js`, use `window.pywebview.api.save_report_file(...)` when running inside PyWebView, falling back to browser `Blob` download on web.

### Phase 2 Acceptance Criteria
- Running `python desktop.py` opens the native Edge WebView2 window, loads React, signs in via Supabase, and keeps the session after closing and reopening.
- Analyzing a local `.pbix` completes in seconds using PC RAM without Render's 512 MB limit.
- PDF and Excel downloads open a native Windows Save As dialog and save valid files.

---

## Phase 3: Security Hardening & Windows Packaging

**Goal:** Eliminate credential leaks in distributed `.exe` builds and produce a fast-starting Windows installer.

### Tasks
1. **Remove Hardcoded Tenant/Client Defaults (`frontend/src/pages/ServiceTest.jsx`)**
   - Remove the hardcoded default `customClientId` and `customTenantId` UUIDs; load from user config / `localStorage` or env/settings.
2. **Remove Raw Postgres `DATABASE_URL` from Client Builds**
   - Never bundle a raw Postgres password (`DATABASE_URL`) inside a distributed `.exe`.
   - Sync `jobs` and `rule_violations` to Supabase via **Supabase PostgREST API + Row-Level Security (RLS)** authenticated with the user's Supabase JWT, keeping local SQLite (`pbi_qa.db`) as offline fallback.
3. **Azure OAuth Loopback Support**
   - Ensure `http://localhost:5000` (and/or system-browser loopback) is documented and supported for Azure AD Delegated OAuth + Microsoft Authenticator MFA.
4. **PyInstaller (`--onedir`) + Inno Setup Installer**
   - Build frontend: `cd frontend && npm run build`.
   - Create a PyInstaller `.spec` using `--onedir` (avoids `--onefile` `%TEMP%` extraction lag and Windows Defender slowdowns) bundling `frontend/dist`, `backend/rules_config.json`, and `backend/core/sample_models`.
   - Enable `longPathAware` in the Windows application manifest (handles >260-char and OneDrive paths).
   - Wrap the `--onedir` output into `PBI-QA-Suite-Setup.exe` with **Inno Setup**, and add a lightweight startup check against a release JSON manifest for update notifications.

### Phase 3 Acceptance Criteria
- No database passwords or service-role secrets exist anywhere in the packaged `--onedir` / installer bundle.
- `PBI-QA-Suite-Setup.exe` installs cleanly on Windows 10/11, launches without console flicker, and passes both Process 1 (`.pbix`) and Process 2 (Power BI Service) smoke tests.

---

## Phase 4: Optional AI Layer (LLM & Vision Enhancements)

**Goal:** Augment deterministic QA checks with opt-in LLM and Vision capabilities without replacing deterministic rules.

### Tasks
1. **AI-Powered DAX & M Refactoring (`backend/core/dax_performance_profiler.py`)**
   - Replace the regex `KEEPFILTERS( )` placeholder in `_generate_optimized_dax()` with an opt-in LLM call (e.g., Gemini API) grounded in the model's actual table/column schema to output valid `VAR` / `RETURN` and `KEEPFILTERS` / `TREATAS` expressions.
   - Add Power Query (M) query-folding and parameterization suggestions.
2. **Executive QA Summary**
   - Generate a concise, prioritized remediation summary from the compiled `RuleViolation` list for stakeholders.
3. **Visual Screenshot Anomaly Detection**
   - Pass real Playwright page screenshots to a multimodal vision model to detect clipped labels, overlapping legends, low contrast, and formatting anomalies.

### Phase 4 Acceptance Criteria
- AI features are strictly opt-in (graceful fallback when no API key is configured).
- Deterministic rule checks remain 100% unchanged and reproducible.

---

## Final Verification Commands

```powershell
# 1. Backend tests & smoke verification
python -m pytest -v backend/tests
python backend/verify_backend.py

# 2. Frontend production build
cd frontend
npm run build

# 3. Desktop launch smoke test (after Phase 2)
cd ..
python desktop.py
```
