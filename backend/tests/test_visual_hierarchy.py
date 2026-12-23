"""Sheet -> Group -> Visual hierarchy in ReportBuilder.build_json and /api/jobs/<id>/result."""
import datetime
import json
import os
import uuid
from types import SimpleNamespace

import pytest

from backend.core.report_builder import ReportBuilder
from backend.core.visual_hierarchy import build_measure_deps, indirect_measures

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

MEASURES = {
    "Total Sales": "SUM(Sales[Amount])",
    "Gross Sales": "[Total Sales] + [Discounts]",
    "Discounts": "SUM(Sales[Discount])",
    "Sales Growth %": "DIVIDE([Gross Sales], [Sales LY])",
    "Sales LY": "CALCULATE([Total Sales], SAMEPERIODLASTYEAR('Calendar'[Date]))",
    "Loop A": "[Loop B] + 1",
    "Loop B": "[Loop A] + 1",
}


def _visual(name, vtype, title, selects, parent=None, filters=None):
    cfg = {
        "name": name,
        "singleVisual": {
            "visualType": vtype,
            "prototypeQuery": {
                "From": [{"Name": "s", "Entity": "Sales"}, {"Name": "c", "Entity": "Calendar"}],
                "Select": selects,
            },
            "vcObjects": {"title": [{"properties": {"text": {"expr": {"Literal": {"Value": f"'{title}'"}}}}}]},
        },
    }
    if parent:
        cfg["parentGroupName"] = parent
    vc = {"name": name, "config": json.dumps(cfg)}
    if filters:
        vc["filters"] = json.dumps(filters)
    return vc


def _measure(alias, prop):
    return {"Measure": {"Expression": {"SourceRef": {"Source": alias}}, "Property": prop}, "Name": f"Sales.{prop}"}


def _column(alias, prop, entity):
    return {"Column": {"Expression": {"SourceRef": {"Source": alias}}, "Property": prop}, "Name": f"{entity}.{prop}"}


def _layout():
    group = {"name": "grp1", "config": json.dumps({"name": "grp1", "singleVisualGroup": {"displayName": "Sales Performance"}})}
    visuals = [
        group,
        _visual("v1", "clusteredColumnChart", "Gross Sales by Month",
                [_measure("s", "Total Sales"), _measure("s", "Gross Sales"), _column("c", "Month", "Calendar"),
                 _column("c", "Year", "Calendar")], parent="grp1"),
        _visual("v2", "card", "Growth Card", [_measure("s", "Sales Growth %")], parent="grp1"),
        _visual("v3", "slicer", "Region Slicer", [_column("s", "Region", "Sales")],
                filters=[{"expression": {"Column": {"Expression": {"SourceRef": {"Entity": "Sales"}}, "Property": "Channel"}}}]),
    ]
    return json.dumps({"sections": [
        {"name": "p1", "displayName": "Sales Overview", "visualContainers": visuals},
        {"name": "p2", "displayName": "Hidden Page", "visibility": 1, "visualContainers": []},
    ]})


def _job():
    return SimpleNamespace(id=str(uuid.uuid4()), method="pbix", source="Sales.pbix",
                           started_at=datetime.datetime.utcnow(), completed_at=None)


VIOLATIONS = [
    {"category": "font_consistency", "status": "warning", "target": "Font Consistency (Sales Overview - Growth Card)",
     "message": "Visual 'Growth Card' on page 'Sales Overview' uses 'Arial'.", "suggested_fix": "",
     "page_name": "Sales Overview", "visual_id": "v2", "visual_title": "Growth Card"},
    {"category": "visual_alignment", "status": "warning", "target": "Visual Alignment (Sales Overview)",
     "message": "Visuals 'Gross Sales by Month' and 'Region Slicer' on page 'Sales Overview' differ by 3px in y.",
     "suggested_fix": "", "page_name": "Sales Overview"},
    {"category": "dax_complexity", "status": "fail", "target": "Measure: Sales LY",
     "message": "Too complex", "suggested_fix": ""},
    {"category": "dax_naming", "status": "pass", "target": "Measure: Total Sales", "message": "ok", "suggested_fix": ""},
]


def test_measure_dependencies_are_transitive_and_cycle_safe():
    deps = build_measure_deps(MEASURES)
    assert deps["Gross Sales"] == {"Total Sales", "Discounts"}
    assert indirect_measures(["Sales Growth %"], deps) == ["Discounts", "Gross Sales", "Sales LY", "Total Sales"]
    assert indirect_measures(["Loop A"], deps) == ["Loop B"]


def test_build_json_adds_sheet_group_visual_hierarchy():
    report = ReportBuilder.build_json(_job(), VIOLATIONS, layout_str=_layout(), dax_measures=MEASURES)
    pages = report["page_grouped_view"]["pages"]
    assert [p["page_name"] for p in pages] == ["Sales Overview"]
    page = pages[0]

    # Backward-compatible buckets are still there
    for key in ("dax_results", "visual_results", "page_level_results"):
        assert key in page
    assert page["page_index"] == 1 and page["page_total"] == 1

    assert page["visual_count"] == 3
    assert page["group_count"] == 1
    assert page["grouped_visual_count"] == 2
    group = page["visual_groups"][0]
    assert group["group_name"] == "Sales Performance"
    assert group["visual_ids"] == ["v1", "v2"]

    by_id = {v["visual_id"]: v for v in page["visuals"]}
    chart = by_id["v1"]
    assert chart["visual_title"] == "Gross Sales by Month"
    assert chart["visual_type"] == "clusteredColumnChart"
    assert chart["group_id"] == "grp1"
    assert chart["direct_measures"] == ["Total Sales", "Gross Sales"]
    assert chart["indirect_measures"] == ["Discounts"]
    assert chart["columns"] == ["Calendar[Month]", "Calendar[Year]"]

    card = by_id["v2"]
    assert card["direct_measures"] == ["Sales Growth %"]
    assert "Sales LY" in card["indirect_measures"]

    slicer = by_id["v3"]
    assert slicer["group_id"] is None
    assert slicer["direct_measures"] == []
    assert slicer["columns"] == ["Sales[Region]", "Sales[Channel]"]

    # Findings: by visual_id, by title mention, by direct/indirect measure
    assert [f["category"] for f in card["findings"]] == ["font_consistency", "dax_complexity", "dax_naming"]
    assert card["status"] == "fail"
    assert {f["category"] for f in chart["findings"]} == {"visual_alignment", "dax_naming"}
    assert chart["status"] == "warning"
    assert [f["category"] for f in slicer["findings"]] == ["visual_alignment"]
    assert group["status"] == "fail"
    assert page["visuals_with_issues_count"] == 3
    assert page["connected_measures_count"] == 5  # Total, Gross, Discounts, Growth %, Sales LY


def test_hierarchy_without_measures_still_lists_visuals():
    report = ReportBuilder.build_json(_job(), [], layout_str=_layout())
    page = report["page_grouped_view"]["pages"][0]
    chart = next(v for v in page["visuals"] if v["visual_id"] == "v1")
    # Measure nodes in the layout are still recognised as measures, but no expressions -> no indirect ones
    assert chart["direct_measures"] == ["Total Sales", "Gross Sales"]
    assert chart["indirect_measures"] == []


def test_job_result_uses_saved_measures_for_historical_jobs(app, client):
    from backend.core.job_progress import save_job_debug_json
    from backend.models.job import Job, RuleViolation

    session = app.db_session_factory()
    job_id = str(uuid.uuid4())
    session.add(Job(id=job_id, user_id="00000000-0000-0000-0000-000000000000", method="pbix", source="Sales.pbix",
                    status="complete", started_at=datetime.datetime.utcnow(), layout_str=_layout()))
    session.add(RuleViolation(job_id=job_id, category="dax_complexity", target="Measure: Sales LY", status="fail",
                              message="Too complex", suggested_fix=""))
    session.commit()
    session.close()
    save_job_debug_json(job_id, "dax_measures", MEASURES)

    resp = client.get(f"/api/jobs/{job_id}/result")
    assert resp.status_code == 200
    page = resp.get_json()["page_grouped_view"]["pages"][0]
    card = next(v for v in page["visuals"] if v["visual_id"] == "v2")
    assert "Sales LY" in card["indirect_measures"]
    assert card["status"] == "fail"


@pytest.fixture()
def app():
    from backend.app import create_app
    application = create_app()
    application.config.update(SUPABASE_URL="", SUPABASE_ANON_KEY="", TESTING=True)
    return application


@pytest.fixture()
def client(app):
    return app.test_client()


@pytest.mark.parametrize("sample", ["Mistaken_QA_Violations_Report.pbix", "Large_Enterprise_Sales_Report.pbix"])
def test_sample_reports_produce_visual_hierarchy(sample):
    path = os.path.join(REPO_ROOT, "test_samples", sample)
    if not os.path.exists(path):
        pytest.skip(f"{sample} not present")
    from backend.core.pbix_parser import PBIXParser
    meta = PBIXParser(path).parse()
    report = ReportBuilder.build_json(_job(), meta.get("layout_violations", []) or [],
                                      layout_str=meta.get("layout_str"), dax_measures=meta.get("dax_measures"))
    pages = report["page_grouped_view"]["pages"]
    assert pages
    for page in pages:
        assert page["visual_count"] == len(page["visuals"]) > 0
        for v in page["visuals"]:
            assert v["visual_id"] and v["visual_type"] and v["status"] in ("pass", "warning", "fail")


def test_alignment_findings_match_fallback_visual_names():
    # check_visual_alignment names visuals "<type> #<index>" when it cannot read the title
    finding = {"category": "visual_alignment", "status": "warning", "target": "Visual Alignment (Sales Overview)",
               "message": "Visuals 'card #2' and 'slicer #3' on page 'Sales Overview' overlap.", "suggested_fix": "",
               "page_name": "Sales Overview"}
    report = ReportBuilder.build_json(_job(), [finding], layout_str=_layout(), dax_measures=MEASURES)
    by_id = {v["visual_id"]: v for v in report["page_grouped_view"]["pages"][0]["visuals"]}
    assert [f["category"] for f in by_id["v2"]["findings"]] == ["visual_alignment"]
    assert [f["category"] for f in by_id["v3"]["findings"]] == ["visual_alignment"]
    assert by_id["v1"]["findings"] == []


def test_admin_user_registration_survives_parallel_first_load(app):
    """Parallel admin requests on a fresh database must not 500 on the duplicate user insert."""
    from flask import g
    from backend.api import routes_admin
    from backend.models.admin import AppUser

    email = "race@example.com"
    other = app.db_session_factory()
    other.add(AppUser(id=str(uuid.uuid4()), email=email, name="race", role="Admin", status="Active"))
    other.commit()
    other.close()

    session = app.db_session_factory()
    real_query = session.query
    calls = {"n": 0}

    class _Miss:
        def filter(self, *a, **k):
            return self

        def first(self):
            return None

    def query(model, *rest):
        # First lookup "misses" the row the other request just inserted
        if model is AppUser and calls["n"] == 0:
            calls["n"] += 1
            return _Miss()
        return real_query(model, *rest)

    session.query = query
    with app.test_request_context("/api/admin/users"):
        g.user_id = str(uuid.uuid4())
        g.user = {"email": email}
        routes_admin._touch_current_user(session)  # must not raise
    session.close()

    check = app.db_session_factory()
    rows = check.query(AppUser).filter(AppUser.email == email).all()
    assert len(rows) == 1 and rows[0].last_login is not None
    check.close()
