# -*- mode: python ; coding: utf-8 -*-
# Single-file (.exe) PyInstaller spec for PBI QA Suite Desktop Heavy (served by Web Lite download).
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

a.datas = [d for d in a.datas if not os.path.basename(d[0]).lower().endswith(EXCLUDED_NAMES)]

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name="PBI-QA-Suite",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    manifest=os.path.join(SPECPATH, "app.manifest"),
    icon=os.path.join(SPECPATH, "app.ico") if os.path.isfile(os.path.join(SPECPATH, "app.ico")) else None,
)
