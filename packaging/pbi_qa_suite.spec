# -*- mode: python ; coding: utf-8 -*-
# PyInstaller spec for the PBI QA Suite Windows desktop app.
#   pyinstaller packaging/pbi_qa_suite.spec --noconfirm --clean
# --onedir (COLLECT) on purpose: no %TEMP% extraction on every launch (fast start, far fewer
# Windows Defender scans than --onefile).
#
# Bundled read-only assets: frontend/dist, backend/rules_config.json, backend/core/sample_models,
# and backend/build_config.json (public Supabase URL + anon key only).
# NEVER bundled: backend/.env, frontend/.env, *.db, backend/storage/ (see EXCLUDED_NAMES).
import os
from PyInstaller.utils.hooks import collect_data_files, collect_submodules

ROOT = os.path.abspath(os.path.join(SPECPATH, ".."))

def p(*parts):
    return os.path.join(ROOT, *parts)

dist_dir = p("frontend", "dist")
if not os.path.isfile(os.path.join(dist_dir, "index.html")):
    raise SystemExit("frontend/dist is missing. Run: cd frontend && npm run build")

datas = [
    (dist_dir, "frontend/dist"),
    (p("backend", "rules_config.json"), "backend"),
    (p("backend", "core", "sample_models"), "backend/core/sample_models"),
]
if os.path.isfile(p("backend", "build_config.json")):
    datas.append((p("backend", "build_config.json"), "backend"))

datas += collect_data_files("webview")
datas += collect_data_files("reportlab")
datas += collect_data_files("pbixray")

hiddenimports = (
    collect_submodules("backend")
    + collect_submodules("webview")
    + ["clr", "sqlalchemy.dialects.sqlite", "openpyxl", "msal"]
)

EXCLUDED_NAMES = (".env", ".db", ".sqlite")

a = Analysis(
    [p("desktop.py")],
    pathex=[ROOT],
    binaries=[],
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    runtime_hooks=[],
    excludes=["tkinter", "gunicorn", "pytest", "psycopg", "psycopg2", "IPython", "matplotlib"],
    noarchive=False,
)

# Defence in depth: drop anything that looks like an env file or a database.
a.datas = [d for d in a.datas if not os.path.basename(d[0]).lower().endswith(EXCLUDED_NAMES)]

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="PBI-QA-Suite",
    console=False,            # windowed: no console flicker
    disable_windowed_traceback=False,
    manifest=os.path.join(SPECPATH, "app.manifest"),
    icon=os.path.join(SPECPATH, "app.ico") if os.path.isfile(os.path.join(SPECPATH, "app.ico")) else None,
    upx=False,                # UPX-packed binaries trigger more antivirus false positives
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    name="PBI-QA-Suite",
)
