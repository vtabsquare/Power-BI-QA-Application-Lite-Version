# Web Lite edition

One code base, two editions. `PBI_QA_DESKTOP` (or the packaged `.exe`) selects Desktop Heavy; otherwise the server runs as Web Lite.

| | Web Lite | Desktop Heavy |
|---|---|---|
| File size | `WEB_MAX_UPLOAD_MB` (25) | 200 MB upload; files picked on the PC are read in place |
| Jobs at once | 1 | 2 |
| Uploaded file | deleted when the job ends | user's own file is never touched |
| Admin page | own jobs and files; full view for `ADMIN_EMAILS` or Supabase `app_metadata.role = admin` | everything on this PC |

## Try it locally

```powershell
py launch.py
```

This starts the web app, opens it in the browser and opens the desktop app. Use `--web` or `--desktop` for one of them; Ctrl+C stops everything. `scripts\` has separate PowerShell versions.

Both use the Supabase project in `backend/.env` and `frontend/.env` for accounts and finished-job history, and separate local databases in `.local/`.

## Centralized login

1. The desktop app opens `WEB_APP_URL/desktop-login` in the browser.
2. The user logs in on the web page. The password is never typed into the desktop app.
3. The browser returns a one-time code to the desktop app on the same PC and shows "Login successful".
4. The desktop app exchanges the code, checks the account with Supabase and opens.

At every start the desktop app checks the saved login online. Without internet it shows the login page.
Until `WEB_APP_URL` is set, the desktop app keeps its own email and password form.

## Job history

Desktop pushes its finished jobs to Supabase and fetches the ones run on the web, limited to the user's own rows. Fetched jobs show all findings; the page layout and report images stay in the edition that ran the job, and the PDF is recreated on request. `docs/supabase/desktop_sync_rls.sql` must have been run.

## Before going live (not done yet)

1. Run `docs/supabase/desktop_sync_rls.sql`, then `docs/supabase/web_lite_rls.sql` after the first start.
2. In Render set the Supabase values, `DATABASE_URL`, `ADMIN_EMAILS`, `WEB_APP_URL` (the public site) and `DESKTOP_DOWNLOAD_URL`.
3. In Supabase, add the public site to the allowed redirect URLs.
4. Build the desktop app with the web address: `$env:WEB_APP_URL = "https://..."`, then `packaging\build_desktop.ps1`.
5. Zip the whole `dist\PBI-QA-Suite` folder for GitHub Releases. The `.exe` does not run without the files next to it.

Keep one server process (`gunicorn --workers 1`): job progress and login codes live in memory.
