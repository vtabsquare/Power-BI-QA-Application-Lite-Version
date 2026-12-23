"""
Optional AI layer (Phase 4).

Every feature here is strictly opt-in: when no GEMINI_API_KEY is configured (or
AI_FEATURES_ENABLED=false) the methods return None / a deterministic fallback and never
make a network call. Nothing in this module changes the deterministic rule checks or the
pass/fail status of any RuleViolation; AI output is advisory and labelled as such.
"""
import base64
import json
import os
import re

import requests

from backend.config import Config

GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
TABLE_COLUMN_RE = re.compile(r"(?:'([^']+)'|\b([A-Za-z_][A-Za-z0-9_ ]*?))\s*\[([^\]]+)\]")


class AIUnavailableError(RuntimeError):
    """AI features are not configured, or the model call failed."""


def ai_enabled():
    return bool(Config.AI_FEATURES_ENABLED and Config.GEMINI_API_KEY)


def _call_gemini(prompt, images=None, expect_json=True, timeout=60):
    """Single Gemini generateContent call. Returns parsed JSON (expect_json) or text."""
    if not ai_enabled():
        raise AIUnavailableError("AI features are disabled (no GEMINI_API_KEY configured).")

    parts = [{"text": prompt}]
    for img in images or []:
        parts.append({"inline_data": {"mime_type": img.get("mime_type", "image/png"), "data": img["data"]}})

    body = {
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {"temperature": 0.2},
    }
    if expect_json:
        body["generationConfig"]["responseMimeType"] = "application/json"

    try:
        res = requests.post(
            GEMINI_ENDPOINT.format(model=Config.GEMINI_MODEL),
            headers={"x-goog-api-key": Config.GEMINI_API_KEY, "Content-Type": "application/json"},
            json=body,
            timeout=timeout,
        )
    except requests.RequestException as e:
        raise AIUnavailableError(f"AI request failed: {e}") from e

    if res.status_code != 200:
        raise AIUnavailableError(f"AI model returned HTTP {res.status_code}: {res.text[:200]}")

    try:
        text = res.json()["candidates"][0]["content"]["parts"][0]["text"]
    except (KeyError, IndexError, ValueError) as e:
        raise AIUnavailableError(f"Unexpected AI response shape: {e}") from e

    if not expect_json:
        return text
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned)
    try:
        return json.loads(cleaned)
    except ValueError as e:
        raise AIUnavailableError(f"AI response was not valid JSON: {e}") from e


# ---------------------------------------------------------------------------
# Schema grounding
# ---------------------------------------------------------------------------

def extract_schema(dax_expressions, extra_tables=None):
    """Build {table: [columns]} from Table[Column] references in the model's own DAX.
    Bare [Name] references (measures) are ignored."""
    schema = {}
    for expr in dax_expressions:
        for quoted, bare, col in TABLE_COLUMN_RE.findall(expr or ""):
            table = (quoted or bare or "").strip()
            if not table or table.upper() in DAX_FUNCTION_WORDS:
                continue
            schema.setdefault(table, set()).add(col.strip())
    for t in extra_tables or []:
        schema.setdefault(t, set())
    return {t: sorted(cols) for t, cols in sorted(schema.items())}


DAX_FUNCTION_WORDS = {"VAR", "RETURN", "IN", "AND", "OR", "NOT"}


# ---------------------------------------------------------------------------
# 1. DAX refactoring and Power Query suggestions
# ---------------------------------------------------------------------------

def refactor_dax(measure_name, expression, bottlenecks, schema, measure_names=None):
    """Ask the model for a semantically equivalent, faster rewrite grounded in the schema.
    Returns {"optimized_dax", "explanation", "uses_only_known_columns"} or raises AIUnavailableError."""
    prompt = (
        "You are a senior Power BI / DAX performance engineer.\n"
        "Rewrite the measure below so it returns exactly the same result but is faster, using VAR/RETURN, "
        "KEEPFILTERS or TREATAS where they genuinely help. Use ONLY tables and columns from the schema and "
        "measures from the measure list. Do not invent objects. If the measure is already optimal, return it unchanged.\n\n"
        f"Measure name: {measure_name}\n"
        f"Current DAX:\n{expression}\n\n"
        f"Detected bottlenecks: {json.dumps([b.get('type') for b in bottlenecks or []])}\n"
        f"Schema (table -> columns): {json.dumps(schema)}\n"
        f"Other measures: {json.dumps(sorted(measure_names or [])[:300])}\n\n"
        'Respond as JSON: {"optimized_dax": "<DAX expression only, no measure name or =>", '
        '"explanation": "<two or three sentences>"}'
    )
    result = _call_gemini(prompt)
    optimized = str(result.get("optimized_dax") or "").strip()
    if not optimized:
        raise AIUnavailableError("AI returned an empty DAX expression.")
    return {
        "optimized_dax": optimized,
        "explanation": str(result.get("explanation") or "").strip(),
        "uses_only_known_columns": _references_known_columns(optimized, schema),
    }


def _references_known_columns(expression, schema):
    known = {(t.lower(), c.lower()) for t, cols in schema.items() for c in cols}
    if not known:
        return None
    for quoted, bare, col in TABLE_COLUMN_RE.findall(expression):
        table = (quoted or bare or "").strip()
        if table and table.upper() not in DAX_FUNCTION_WORDS and (table.lower(), col.strip().lower()) not in known:
            return False
    return True


def suggest_m_query(query_name, m_code):
    """Query-folding and parameterization suggestions for one Power Query (M) query."""
    prompt = (
        "You are a Power Query (M) expert. Review the query below for (1) steps that likely break query folding "
        "and (2) hard-coded values (server names, file paths, dates, environment names) that should be parameters.\n\n"
        f"Query name: {query_name}\nM code:\n{m_code}\n\n"
        'Respond as JSON: {"suggestions": [{"step": "<step name>", "type": "folding" | "parameterize" | "other", '
        '"issue": "<what is wrong>", "fix": "<what to change>"}]} with at most 6 items. Empty list if none.'
    )
    result = _call_gemini(prompt)
    suggestions = result.get("suggestions") if isinstance(result, dict) else None
    return [s for s in (suggestions or []) if isinstance(s, dict)][:6]


# ---------------------------------------------------------------------------
# 2. Executive QA summary
# ---------------------------------------------------------------------------

def deterministic_summary(report_json):
    """Rule-based summary used when AI is off (and as grounding for the AI version)."""
    findings = []
    for sec in report_json.get("sections", []) or []:
        for r in sec.get("results", []) or []:
            if r.get("status") in ("fail", "warning", "error"):
                findings.append((sec.get("category_name") or sec.get("category"), r))

    fails = [f for f in findings if f[1].get("status") in ("fail", "error")]
    warns = [f for f in findings if f[1].get("status") == "warning"]
    by_cat = {}
    for cat, r in findings:
        entry = by_cat.setdefault(cat, {"fail": 0, "warning": 0})
        entry["fail" if r.get("status") in ("fail", "error") else "warning"] += 1
    ranked = sorted(by_cat.items(), key=lambda kv: (-kv[1]["fail"], -kv[1]["warning"]))

    summary = report_json.get("summary", {}) or {}
    lines = [
        f"{summary.get('total_checks', 0)} checks: {summary.get('passed', 0)} passed, "
        f"{summary.get('warnings', 0)} warnings, {summary.get('failed', 0)} failed.",
    ]
    if not findings:
        lines.append("No failures or warnings were recorded.")
    else:
        lines.append("Areas to fix first:")
        for cat, counts in ranked[:5]:
            lines.append(f"- {cat}: {counts['fail']} failed, {counts['warning']} warnings")
        if fails:
            lines.append("Top failures:")
            for cat, r in fails[:5]:
                lines.append(f"- [{cat}] {r.get('target')}: {r.get('suggested_fix') or r.get('message')}")
    return {
        "headline": lines[0],
        "markdown": "\n".join(lines),
        "priorities": [{"category": c, **counts} for c, counts in ranked[:10]],
        "fail_count": len(fails),
        "warning_count": len(warns),
    }


def executive_summary(report_json):
    """Returns {"source": "ai"|"deterministic", ...}. Falls back to the deterministic summary."""
    base = deterministic_summary(report_json)
    if not ai_enabled():
        return {"source": "deterministic", **base}

    findings = []
    for sec in report_json.get("sections", []) or []:
        for r in sec.get("results", []) or []:
            if r.get("status") in ("fail", "warning", "error"):
                findings.append({
                    "category": sec.get("category_name") or sec.get("category"),
                    "status": r.get("status"),
                    "target": r.get("target"),
                    "message": (r.get("message") or "")[:300],
                    "fix": (r.get("suggested_fix") or "")[:200],
                })
    prompt = (
        "Write a concise executive QA summary of a Power BI report for business stakeholders. "
        "Use ONLY the findings provided; do not invent issues or change any pass/fail status.\n\n"
        f"Report: {report_json.get('source')}\nTotals: {json.dumps(report_json.get('summary', {}))}\n"
        f"Findings (failures and warnings): {json.dumps(findings[:150])}\n\n"
        'Respond as JSON: {"headline": "<one sentence>", "markdown": "<5-12 line markdown summary with a '
        'prioritized remediation list (P1/P2/P3) and the business impact of each>"}'
    )
    try:
        result = _call_gemini(prompt)
        return {
            "source": "ai",
            "model": Config.GEMINI_MODEL,
            "headline": str(result.get("headline") or base["headline"]),
            "markdown": str(result.get("markdown") or base["markdown"]),
            "priorities": base["priorities"],
            "fail_count": base["fail_count"],
            "warning_count": base["warning_count"],
        }
    except AIUnavailableError as e:
        return {"source": "deterministic", "ai_error": str(e), **base}


# ---------------------------------------------------------------------------
# 3. Visual screenshot anomaly detection
# ---------------------------------------------------------------------------

def analyze_screenshot(png_path, page_name=None):
    """Ask a multimodal model to flag visual anomalies in one real report screenshot."""
    if not os.path.isfile(png_path):
        raise AIUnavailableError(f"Screenshot not found: {png_path}")
    with open(png_path, "rb") as f:
        data = base64.b64encode(f.read()).decode("ascii")
    prompt = (
        "This is a screenshot of a Power BI report page"
        + (f" named '{page_name}'" if page_name else "")
        + ". Find visual quality problems: clipped or truncated labels, overlapping legends or visuals, "
        "low text contrast, inconsistent formatting, empty or error visuals. Only report what you can see.\n"
        'Respond as JSON: {"anomalies": [{"type": "clipped_label" | "overlap" | "low_contrast" | "formatting" | '
        '"error_visual" | "other", "severity": "low" | "medium" | "high", "location": "<where on the page>", '
        '"description": "<what is wrong>"}]} — empty list if the page looks fine.'
    )
    result = _call_gemini(prompt, images=[{"mime_type": "image/png", "data": data}], timeout=90)
    anomalies = result.get("anomalies") if isinstance(result, dict) else None
    return [a for a in (anomalies or []) if isinstance(a, dict)]
