"""Test isolation: never touch the real database, Power BI tenant or AI service from tests.

Environment variables set here win over backend/.env because load_dotenv never overrides
variables that already exist.
"""
import os
import sys
import tempfile

_TMP = tempfile.mkdtemp(prefix="pbi_qa_tests_")
os.environ["PBI_QA_DATA_DIR"] = _TMP
os.environ["DATABASE_URL"] = f"sqlite:///{os.path.join(_TMP, 'test.db')}".replace("\\", "/")
os.environ["MOCK_SERVICE"] = "true"
os.environ["GEMINI_API_KEY"] = ""
os.environ["SUPABASE_SYNC_ENABLED"] = "false"
os.environ.pop("PBI_QA_DESKTOP", None)

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)
