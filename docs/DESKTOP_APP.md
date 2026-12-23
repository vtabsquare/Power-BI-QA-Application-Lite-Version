# PBI QA Suite: Windows desktop app

The desktop app runs the same Flask API and React UI as the web version, but in one local
process on `127.0.0.1`, shown in a native Microsoft Edge WebView2 window (PyWebView).
`.pbix` analysis uses this PC's RAM, so the 512 MB Render limit no longer applies.

## Run from source

```powershell
cd frontend; npm install; npm run build; cd ..
py -3.13 -m pip install -r requirements-desktop.txt
py -3.13 desktop.py
```

* `py -3.13 desktop.py --server-only` runs the same server without a window (debugging).
* `PBI_QA_DEBUG=1` enables WebView2 dev tools.

## Where data lives

| What | Location |
| --- | --- |
| Uploads, reports, debug JSON | `%LOCALAPPDATA%\PBI-QA-Suite\uploads`, `reports`, `debug` |
| Local database (offline source of truth) | `%LOCALAPPDATA%\PBI-QA-Suite\pbi_qa.db` (SQLite) |
| Saved sign-in (WebView2 profile) | `%LOCALAPPDATA%\PBI-QA-Suite\webview_data` |
| Logs | `%LOCALAPPDATA%\PBI-QA-Suite\logs\pbi_qa_suite.log` |
| Optional per-user settings | `%LOCALAPPDATA%\PBI-QA-Suite\.env` |

Read-only assets (`frontend/dist`, `backend/rules_config.json`, `backend/core/sample_models`)
are read from the PyInstaller bundle (`sys._MEIPASS`) when frozen.

In desktop mode `DATABASE_URL` is ignored on purpose: the app never needs a Postgres password.

## Port and origin

The app uses `http://localhost:5000`. If 5000 is busy it tries 5010-5019, then any free port.
A different port is a different origin, so the saved sign-in and the Azure redirect URI only
match on the usual port. Force one with `PBI_QA_PORT`.

## Startup and shutdown

* On start, jobs left `running` / `queued` by an earlier run are marked `failed`
  ("Interrupted by application close").
* On window close, active jobs are asked to cancel and the job executors stop.

## Azure AD (Power BI Service, Process 2)

Register these redirect URIs on the Azure app registration, platform **Mobile and desktop
applications** (public client, no secret in the app):

* `http://localhost:5000` (sign-in inside the app window)
* `http://localhost:5000/api/service/oauth/loopback` (sign-in through the system browser)

When Conditional Access or Microsoft Authenticator MFA blocks sign-in inside WebView2, keep
"Sign in through my default browser" ticked on the Service Test page. The app opens Microsoft
sign-in in the default browser; the browser is redirected to the local loopback URL; the app
window collects the code and finishes sign-in.

The Client ID / Tenant ID fields start empty: each organization enters its own (saved per PC).
For service-principal mode, put `CLIENT_ID`, `CLIENT_SECRET`, `TENANT_ID` in the user's own
`%LOCALAPPDATA%\PBI-QA-Suite\.env`. Never put them in the build.

## Cloud sync (Supabase)

Finished jobs and their findings are pushed to Supabase through PostgREST with the signed-in
user's JWT, so Row-Level Security limits each user to their own rows. Run
`docs/supabase/desktop_sync_rls.sql` once in the Supabase SQL editor first. Sync runs when a
job finishes and when Job History opens; failures are retried later. Turn it off with
`SUPABASE_SYNC_ENABLED=false`.

## Admin role

Admin endpoints need one of: Supabase `app_metadata.role` = `admin` / `super_admin` (set with
the SQL at the bottom of `desktop_sync_rls.sql`), an email in `ADMIN_EMAILS`, or an Active
Admin / Super Admin entry created by an existing admin in the portal. Without Supabase
configured (single local user), that user is the admin.

## Optional AI layer

Off unless `GEMINI_API_KEY` is set (`GEMINI_MODEL` defaults to `gemini-2.5-flash`).
Report page, "AI Insights": executive summary (works without AI as a rule-based summary),
schema-grounded DAX rewrites, Power Query folding/parameter suggestions, and screenshot
anomaly scanning. AI output is advisory only and never changes a check result.

## Build the installer

```powershell
powershell -ExecutionPolicy Bypass -File packaging\build_desktop.ps1
```

1. Builds the React app (same-origin API).
2. Writes `backend/build_config.json` with **public** values only (Supabase URL + anon key,
   update manifest URL).
3. PyInstaller `--onedir` via `packaging/pbi_qa_suite.spec` (windowed, long-path-aware
   manifest, no UPX). `.env` and `.db` files are filtered out.
4. `packaging/scan_bundle_secrets.py` fails the build if the bundle contains the values of
   `DATABASE_URL`, `CLIENT_SECRET`, `SECRET_KEY`, `GEMINI_API_KEY`, a service-role JWT, a
   Postgres URL with a password, or any `.env` file.
5. Inno Setup 6 (`packaging/installer.iss`) produces `dist\installer\PBI-QA-Suite-Setup.exe`:
   per-user install, no admin rights, warns if the WebView2 runtime is missing.

Update notifications: set `UPDATE_MANIFEST_URL` to an https JSON file like
`{"version": "2.1.0", "url": "https://.../PBI-QA-Suite-Setup.exe", "notes": "..."}`.
The UI can read the result from `window.pywebview.api.get_app_info().update`.

Functional browser tests use the Microsoft Edge already on Windows
(`channel="msedge"`), so no Chromium download is bundled.
