"""Start PBI QA Suite on this PC with one command.

    py launch.py             web app + browser + desktop app
    py launch.py --web       web app + browser only
    py launch.py --desktop   desktop app (and the web app it logs in through), no browser
    py launch.py --build     rebuild the screens first

Press Ctrl+C in this window to stop. Nothing is deployed. Test data is kept in .local/, never in
the DATABASE_URL of backend/.env. The first run installs what is needed and takes a few minutes.
"""
import argparse
import os
import shutil
import socket
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
VENV_PY = ROOT / ".venv" / "Scripts" / "python.exe"
READY = ROOT / ".venv" / "ready"
FRONTEND = ROOT / "frontend"
INDEX = FRONTEND / "dist" / "index.html"


def run(cmd, cwd=ROOT):
    if subprocess.run(cmd, cwd=cwd).returncode != 0:
        raise SystemExit(f"This step failed: {' '.join(map(str, cmd))}")


def prepare_python():
    if READY.exists() and VENV_PY.exists():
        return
    print("First run: installing Python packages (a few minutes)...")
    if not VENV_PY.exists():
        run(["py", "-3.13", "-m", "venv", ".venv"] if shutil.which("py") else [sys.executable, "-m", "venv", ".venv"])
    run([str(VENV_PY), "-m", "pip", "install", "-q", "-r", "requirements.txt", "-r", "requirements-desktop.txt"])
    READY.touch()


def prepare_screens(force):
    sources = [p for p in (FRONTEND / "src").rglob("*") if p.is_file()]
    sources += [p for p in (FRONTEND / ".env", FRONTEND / "index.html", FRONTEND / "package.json") if p.exists()]
    if not force and INDEX.exists() and max(p.stat().st_mtime for p in sources) <= INDEX.stat().st_mtime:
        return
    npm = shutil.which("npm")
    if not npm:
        raise SystemExit("Node.js is needed to build the screens: https://nodejs.org")
    print("Building the screens...")
    if not (FRONTEND / "node_modules").exists():
        run([npm, "ci"], FRONTEND)
    run([npm, "run", "build"], FRONTEND)


def free_port(first=5001):
    for port in range(first, first + 9):
        with socket.socket() as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                print(f"Port {port} is in use, trying the next one.")
    raise SystemExit("No free port found. Close other running copies and try again.")


def start_web(port):
    data = ROOT / ".local" / "web"
    data.mkdir(parents=True, exist_ok=True)
    env = {
        **os.environ,
        "PBI_QA_DESKTOP": "false", "PBI_QA_DATA_DIR": str(data),
        "DATABASE_URL": f"sqlite:///{(data / 'pbi_qa.db').as_posix()}",
        "WEB_MAX_UPLOAD_MB": "25", "QA_MAX_WORKERS": "1",
        "WEB_APP_URL": f"http://localhost:{port}", "LOCAL_BASE_URL": f"http://127.0.0.1:{port}",
    }
    proc = subprocess.Popen([str(VENV_PY), "-m", "flask", "--app", "backend.app", "run",
                             "--host", "127.0.0.1", "--port", str(port), "--with-threads"], cwd=ROOT, env=env)
    for _ in range(120):
        if proc.poll() is not None:
            raise SystemExit("The web app could not start. See the message above.")
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=2):
                return proc
        except OSError:
            time.sleep(0.5)
    proc.terminate()
    raise SystemExit("The web app did not answer in time.")


def start_desktop(port):
    env = {**os.environ, "PBI_QA_DESKTOP": "1", "PBI_QA_DATA_DIR": str(ROOT / ".local" / "desktop"),
           "WEB_APP_URL": f"http://localhost:{port}"}
    return subprocess.Popen([str(VENV_PY), "desktop.py"], cwd=ROOT, env=env)


def main():
    parser = argparse.ArgumentParser(description="Start PBI QA Suite on this PC.")
    choice = parser.add_mutually_exclusive_group()
    choice.add_argument("--web", action="store_true", help="web app only")
    choice.add_argument("--desktop", action="store_true", help="desktop app without opening the browser")
    parser.add_argument("--build", action="store_true", help="rebuild the screens first")
    args = parser.parse_args()

    prepare_python()
    prepare_screens(args.build)
    port = free_port()
    procs = []
    try:
        procs.append(start_web(port))
        if not args.desktop:
            webbrowser.open(f"http://localhost:{port}")
        if not args.web:
            procs.append(start_desktop(port))
        print(f"\nPBI QA Suite is running. Web app: http://localhost:{port}\nPress Ctrl+C here to stop.\n", flush=True)
        while procs[0].poll() is None:
            if args.desktop and procs[1].poll() is not None:
                break  # desktop window closed
            time.sleep(0.5)
    except KeyboardInterrupt:
        pass
    finally:
        for proc in reversed(procs):
            if proc.poll() is None:
                proc.terminate()
        print("Stopped.")


if __name__ == "__main__":
    main()
