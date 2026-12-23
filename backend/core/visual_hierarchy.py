"""Sheet -> Group -> Visual hierarchy for the report results view.

For every visible report page this builds the list of visual groups and visuals,
the measures and columns each visual uses (direct and, through measure-to-measure
references, indirect), and the QA findings that belong to each visual.

Everything is derived from the report layout JSON and the model's DAX measures;
nothing is invented. When the layout has no visual groups, `visual_groups` is empty
and every visual is listed as ungrouped.
"""
import json
import re

STATUS_RANK = {"pass": 0, "warning": 1, "error": 2, "fail": 2}
DAX_FINDING_CATEGORIES = ("dax_naming", "dax_complexity", "dax_calculated_columns", "dax_calculated_column_naming")

# Visual types that carry no data and are not counted as "visuals" by Power BI's selection pane
_DECORATIVE_TYPES = {"shape", "basicShape", "image", "actionButton", "textbox"}

_MEASURE_REF = re.compile(r"(?:'[^']*'|\b[A-Za-z_][\w ]*)?\[([^\]]+)\]")


def _loads(value):
    if isinstance(value, dict):
        return value
    if not value or not isinstance(value, str):
        return {}
    try:
        data = json.loads(value)
        return data if isinstance(data, (dict, list)) else {}
    except (ValueError, TypeError):
        return {}


def _literal(node):
    """First Literal value inside an expression node, with surrounding quotes removed."""
    if isinstance(node, dict):
        lit = node.get("Literal")
        if isinstance(lit, dict):
            val = lit.get("Value")
            if isinstance(val, (str, int, float, bool)):
                return str(val).strip("'\"")
        for child in node.values():
            found = _literal(child)
            if found is not None:
                return found
    elif isinstance(node, list):
        for child in node:
            found = _literal(child)
            if found is not None:
                return found
    return None


def is_page_hidden(section):
    if section.get("visibility") == 1:
        return True
    return _loads(section.get("config")).get("visibility") == 1


def _extract_textbox_text(single):
    """Extract first non-empty line of text from a textbox visual's general paragraphs."""
    for gobj in (single.get("objects") or {}).get("general", []) or []:
        if not isinstance(gobj, dict):
            continue
        for para in (gobj.get("properties") or {}).get("paragraphs", []) or []:
            if not isinstance(para, dict):
                continue
            parts = [
                str(run.get("value", "")).strip()
                for run in (para.get("textRuns") or [])
                if isinstance(run, dict) and str(run.get("value", "")).strip()
            ]
            if parts:
                joined = " ".join(parts)
                return joined[:60] + ("..." if len(joined) > 60 else "")
    return None


def _extract_action_info(single):
    """Detect button/visual link action type (Bookmark, PageNavigation, Drillthrough, WebUrl)."""
    for link in (single.get("vcObjects") or {}).get("visualLink", []) or []:
        if not isinstance(link, dict):
            continue
        props = link.get("properties") or {}
        action_type = _literal(props.get("type"))
        bookmark = _literal(props.get("bookmark"))
        nav_section = _literal(props.get("navigationSection"))
        if action_type or bookmark or nav_section:
            return {
                "action_type": action_type or ("Bookmark" if bookmark else "PageNavigation" if nav_section else None),
                "has_bookmark_action": bool(bookmark) or (str(action_type or "").lower() == "bookmark"),
                "bookmark_target": bookmark,
            }
    return {"action_type": None, "has_bookmark_action": False, "bookmark_target": None}


def visual_title(config, visual_type, idx, direct_measures=None, columns=None):
    """Resolve the most human-readable name for a visual:
    title -> header/button text -> textbox text -> bound DAX measure(s) -> bound column(s) -> fallback.
    """
    single = config.get("singleVisual") or {}
    # 1. vcObjects.title
    for tobj in (single.get("vcObjects") or {}).get("title", []) or []:
        if isinstance(tobj, dict):
            text = _literal((tobj.get("properties") or {}).get("text"))
            if text:
                return text
    # 2. objects.title
    for tobj in (single.get("objects") or {}).get("title", []) or []:
        if isinstance(tobj, dict):
            text = _literal((tobj.get("properties") or {}).get("text"))
            if text:
                return text
    # 3. Button / shape text (objects.text)
    for tobj in (single.get("objects") or {}).get("text", []) or []:
        if isinstance(tobj, dict):
            text = _literal((tobj.get("properties") or {}).get("text"))
            if text:
                return text
    # 4. Textbox paragraph text
    tb_text = _extract_textbox_text(single)
    if tb_text:
        return tb_text
    # 4b. Image filename or alt text
    for iobj in (single.get("objects") or {}).get("image", []) or []:
        if isinstance(iobj, dict):
            src = ((iobj.get("properties") or {}).get("sourceFile") or {}).get("image") or {}
            img_name = _literal(src.get("name")) if isinstance(src, dict) else None
            if img_name:
                return f"Image: {img_name}"
    for lobj in (single.get("vcObjects") or {}).get("visualLink", []) or []:
        if isinstance(lobj, dict):
            tip = _literal((lobj.get("properties") or {}).get("tooltip"))
            if tip:
                return tip
    # 5. Bound DAX measure(s)
    if direct_measures:
        label = ", ".join(str(m) for m in direct_measures[:2])
        if len(direct_measures) > 2:
            label += f" (+{len(direct_measures) - 2})"
        return label
    # 6. Bound column(s)
    if columns:
        col_names = []
        for c in columns[:2]:
            cs = str(c)
            if "[" in cs and "]" in cs:
                col_names.append(cs.split("[")[-1].split("]")[0].strip())
            else:
                col_names.append(cs)
        return ", ".join(col_names)
    return f"{visual_type} #{idx}"


def group_title(config, fallback):
    group = config.get("singleVisualGroup") or {}
    return group.get("displayName") or fallback


def build_measure_deps(dax_measures):
    """measure name -> set of other measures its expression references."""
    names = {str(n) for n in (dax_measures or {})}
    lower_map = {n.lower(): n for n in names}
    deps = {}
    for name, expr in (dax_measures or {}).items():
        refs = set()
        for ref in _MEASURE_REF.findall(str(expr or "")):
            target = lower_map.get(ref.strip().lower())
            if target and target != name:
                refs.add(target)
        deps[str(name)] = refs
    return deps


def indirect_measures(direct, deps):
    """Every measure reachable from the direct measures, excluding the direct ones (cycle-safe)."""
    seen = set(direct)
    stack = list(direct)
    found = []
    while stack:
        current = stack.pop()
        for ref in sorted(deps.get(current, ())):
            if ref not in seen:
                seen.add(ref)
                found.append(ref)
                stack.append(ref)
    return sorted(found, key=str.lower)


def extract_fields(config, filters, measure_names):
    """Return (measures, columns) referenced by a visual's config and filters.

    Measures are plain names; columns are 'Table[Column]'.
    """
    measure_lookup = {m.lower(): m for m in measure_names}
    measures, columns = [], []

    def add_measure(name):
        if name and name not in measures:
            measures.append(name)

    def add_column(table, col):
        if not col:
            return
        label = f"{table}[{col}]" if table else col
        if label not in columns:
            columns.append(label)

    def classify(kind, table, prop):
        if not prop:
            return
        known = measure_lookup.get(prop.lower())
        if kind == "Measure" or known:
            add_measure(known or prop)
        else:
            add_column(table, prop)

    def resolve_entity(expr, aliases):
        src = ((expr or {}).get("SourceRef") or {})
        if src.get("Entity"):
            return src["Entity"]
        return aliases.get(src.get("Source"), src.get("Source") or "")

    def walk(node, aliases):
        if isinstance(node, dict):
            if isinstance(node.get("From"), list):
                aliases = dict(aliases)
                for item in node["From"]:
                    if isinstance(item, dict) and item.get("Name"):
                        aliases[item["Name"]] = item.get("Entity") or item["Name"]
            for kind in ("Measure", "Column"):
                ref = node.get(kind)
                if isinstance(ref, dict) and isinstance(ref.get("Property"), str):
                    classify(kind, resolve_entity(ref.get("Expression"), aliases), ref["Property"])
            hier = node.get("HierarchyLevel")
            if isinstance(hier, dict) and isinstance(hier.get("Level"), str):
                h_expr = ((hier.get("Expression") or {}).get("Hierarchy") or {})
                add_column(resolve_entity(h_expr.get("Expression"), aliases), hier["Level"])
            q = node.get("queryRef")
            if isinstance(q, str) and q:
                inner = re.sub(r"^\w+\((.*)\)$", r"\1", q.strip())
                table, _, field = inner.partition(".")
                if field:
                    classify(None, table, field)
            dn = node.get("displayName")
            if isinstance(dn, str) and dn.lower() in measure_lookup:
                add_measure(measure_lookup[dn.lower()])
            for child in node.values():
                walk(child, aliases)
        elif isinstance(node, list):
            for child in node:
                walk(child, aliases)

    walk(config, {})
    walk(filters, {})
    return measures, columns


def _clean_measure_target(target):
    t = target or ""
    for prefix in ("Measure:", "Calculated Column:", "Complex Measure:", "Column:", "Table:"):
        if t.startswith(prefix):
            t = t[len(prefix):].strip()
    if "[" in t and "]" in t:
        return t.split("[")[-1].split("]")[0].strip().lower()
    return t.strip().lower()


def _mentions(text, title):
    if not title or len(title) < 3:
        return False
    return re.search(r"(?<![\w])" + re.escape(title.lower()) + r"(?![\w])", text) is not None


def finding_matches_visual(finding, visual):
    vid = finding.get("visual_id")
    if vid:
        return vid == visual["visual_id"]
    cat = finding.get("category")
    if cat in DAX_FINDING_CATEGORIES:
        name = _clean_measure_target(finding.get("target", ""))
        linked = {m.lower() for m in visual["direct_measures"] + visual["indirect_measures"]}
        return name in linked
    text = f"{finding.get('target', '')} {finding.get('message', '')}".lower()
    # The alignment check names untitled-looking visuals "<type> #<index>", so match that name too.
    return any(_mentions(text, t) for t in (visual["visual_title"], visual.get("fallback_title")))


def worst_status(statuses):
    worst = "pass"
    for s in statuses:
        if STATUS_RANK.get(s, 0) > STATUS_RANK.get(worst, 0):
            worst = "fail" if s == "error" else s
    return worst


def status_counts(items):
    counts = {"pass": 0, "warning": 0, "fail": 0}
    for item in items:
        s = item.get("status", "pass")
        counts["fail" if s == "error" else s if s in counts else "pass"] += 1
    return counts


def build_page_visuals(section, dax_measures, measure_deps=None):
    """Visuals and visual groups for one layout section (page)."""
    measure_names = [str(n) for n in (dax_measures or {})]
    deps = measure_deps if measure_deps is not None else build_measure_deps(dax_measures)
    containers = section.get("visualContainers", []) or []

    groups_by_id = {}
    visuals = []
    for idx, vc in enumerate(containers):
        config = _loads(vc.get("config"))
        vid = vc.get("name") or config.get("name") or f"visual_{idx}"
        if "singleVisualGroup" in config:
            groups_by_id[vid] = {
                "group_id": vid,
                "group_name": group_title(config, f"Group {len(groups_by_id) + 1}"),
                "parent_group_id": config.get("parentGroupName"),
                "visual_ids": [],
            }
            continue
        single = config.get("singleVisual") or {}
        v_type = single.get("visualType") or "Visual"
        direct, columns = extract_fields(config, _loads(vc.get("filters")), measure_names)
        action_info = _extract_action_info(single)
        visuals.append({
            "visual_id": vid,
            "visual_title": visual_title(config, v_type, idx, direct_measures=direct, columns=columns),
            "visual_type": v_type,
            "fallback_title": f"{v_type} #{idx}",
            "group_id": config.get("parentGroupName"),
            "is_decorative": v_type in _DECORATIVE_TYPES,
            "action_type": action_info["action_type"],
            "has_bookmark_action": action_info["has_bookmark_action"],
            "bookmark_target": action_info["bookmark_target"],
            "direct_measures": direct,
            "indirect_measures": indirect_measures(direct, deps),
            "columns": columns,
            "findings": [],
            "status": "pass",
        })

    # Resolve each visual to its top-level group so nested groups roll up.
    def top_group(gid):
        guard = set()
        while gid in groups_by_id and groups_by_id[gid].get("parent_group_id") in groups_by_id and gid not in guard:
            guard.add(gid)
            gid = groups_by_id[gid]["parent_group_id"]
        return gid

    for v in visuals:
        gid = v["group_id"]
        if gid and gid in groups_by_id:
            root = top_group(gid)
            v["group_id"] = root
            groups_by_id[root]["visual_ids"].append(v["visual_id"])
        else:
            v["group_id"] = None

    visual_groups = [
        {"group_id": g["group_id"], "group_name": g["group_name"], "visual_ids": g["visual_ids"], "visual_count": len(g["visual_ids"])}
        for g in groups_by_id.values()
        if g["visual_ids"] and (g.get("parent_group_id") not in groups_by_id)
    ]
    return visuals, visual_groups


def attach_findings(page_obj, visuals, visual_groups, dax_findings=None):
    """Copy findings onto the visuals they concern and roll up statuses.

    Layout findings come from this page's buckets. DAX findings come from the whole report
    (dax_findings) because a measure used only indirectly is not mapped to any page.
    """
    layout_findings = page_obj.get("visual_results", []) + page_obj.get("page_level_results", [])
    if dax_findings is None:
        dax_findings = page_obj.get("dax_results", [])
    candidates = layout_findings + list(dax_findings)
    for v in visuals:
        v["findings"] = [f for f in candidates if finding_matches_visual(f, v)]
        v["status"] = worst_status(f.get("status") for f in v["findings"])
        v["status_counts"] = status_counts(v["findings"])

    by_id = {v["visual_id"]: v for v in visuals}
    for g in visual_groups:
        members = [by_id[i] for i in g["visual_ids"] if i in by_id]
        g["status"] = worst_status(m["status"] for m in members)
        g["status_counts"] = status_counts(members)

    connected = set()
    for v in visuals:
        connected.update(v["direct_measures"])
        connected.update(v["indirect_measures"])

    page_obj["visuals"] = visuals
    page_obj["visual_groups"] = visual_groups
    page_obj["visual_count"] = len(visuals)
    page_obj["group_count"] = len(visual_groups)
    page_obj["grouped_visual_count"] = sum(1 for v in visuals if v["group_id"])
    page_obj["connected_measures_count"] = len(connected)
    page_obj["visuals_with_issues_count"] = sum(1 for v in visuals if v["status"] != "pass")
    page_obj["status_counts"] = status_counts(visuals)
    return page_obj


def measures_from_profile(profile):
    """Fallback for older jobs: rebuild name -> expression from a cached DAX profile."""
    out = {}
    for p in (profile or {}).get("profiles", []) or []:
        if p.get("table") == "Calculated Column":
            continue
        if p.get("name") and p.get("expression") is not None:
            out[str(p["name"])] = str(p["expression"])
    return out
