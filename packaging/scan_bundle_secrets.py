"""Fail the build if a packaged bundle contains secrets.

    python packaging/scan_bundle_secrets.py dist/PBI-QA-Suite [more paths...]

Checks every file (text and binary) for:
  * the actual secret values in backend/.env (DATABASE_URL, CLIENT_SECRET, SECRET_KEY,
    GEMINI_API_KEY, SUPABASE_SERVICE_ROLE_KEY) - values are never printed;
  * Postgres connection strings that carry a password;
  * Supabase JWTs whose role is service_role;
  * any file named .env.
Exit code 1 when anything is found.
"""
import base64
import json
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SECRET_KEYS = ("DATABASE_URL", "CLIENT_SECRET", "SECRET_KEY", "GEMINI_API_KEY", "SUPABASE_SERVICE_ROLE_KEY")
PG_WITH_PASSWORD = re.compile(rb"postgres(?:ql)?(?:\+\w+)?://[^:/\s\"']+:[^@\s\"']+@")
JWT = re.compile(rb"eyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]{8,}")
PLACEHOLDER_HINTS = (b"password@pooler-host", b"user:password@", b"your_")


def load_env_secrets():
    values = {}
    for env_path in (os.path.join(ROOT, "backend", ".env"), os.path.join(ROOT, ".env")):
        if not os.path.isfile(env_path):
            continue
        with open(env_path, "r", encoding="utf-8", errors="replace") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, _, val = line.partition("=")
                val = val.strip().strip('"').strip("'")
                if key.strip() in SECRET_KEYS and len(val) >= 8 and "your" not in val.lower():
                    values[key.strip()] = val.encode("utf-8")
    return values


def jwt_role(payload_b64):
    try:
        padded = payload_b64 + b"=" * (-len(payload_b64) % 4)
        return json.loads(base64.urlsafe_b64decode(padded)).get("role")
    except Exception:
        return None


def scan(paths):
    secrets = load_env_secrets()
    problems = []
    for base in paths:
        for root, _, files in os.walk(base):
            for name in files:
                fpath = os.path.join(root, name)
                rel = os.path.relpath(fpath, base)
                if name.lower() == ".env" or name.lower().endswith(".env"):
                    problems.append((rel, "env file bundled"))
                    continue
                try:
                    with open(fpath, "rb") as f:
                        data = f.read()
                except OSError:
                    continue
                for key, val in secrets.items():
                    if val in data:
                        problems.append((rel, f"contains the value of {key}"))
                for m in PG_WITH_PASSWORD.finditer(data):
                    snippet = data[m.start():m.end() + 20]
                    if not any(h in snippet for h in PLACEHOLDER_HINTS):
                        problems.append((rel, "Postgres URL with password"))
                        break
                for m in JWT.finditer(data):
                    if jwt_role(m.group(1)) == "service_role":
                        problems.append((rel, "Supabase service_role JWT"))
                        break
    return problems


def main():
    paths = sys.argv[1:] or [os.path.join(ROOT, "dist", "PBI-QA-Suite")]
    missing = [p for p in paths if not os.path.isdir(p)]
    if missing:
        print(f"Not found: {', '.join(missing)}")
        return 2
    problems = scan(paths)
    if problems:
        print("SECRET SCAN FAILED:")
        for rel, why in problems:
            print(f"  {rel}: {why}")
        return 1
    print(f"Secret scan passed ({', '.join(paths)}).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
