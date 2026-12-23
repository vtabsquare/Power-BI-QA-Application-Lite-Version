# PBI QA Suite — Complete UI Redesign & Sheet-Visual Hierarchy (Claude Execution Guide)

> **Instructions for Claude:**
> Implement the UI and backend updates below in `PowerBI-QATesting-Application` for **Local `.pbix` Analysis** **without breaking any existing functionality** (authentication, local `.pbix` upload/analysis, job polling/cancellation, Overview, Power Query, Data Model, Visual Regression, DAX SE/FE Profiler, Mobile Layout, PDF/Excel exports, Admin Portal, or existing pytest tests). Keep existing backend files intact so all tests continue to pass, while hiding Power BI Service options from the user-facing UI.

---

## 1. Target UI & Data Architecture (Local `.pbix` Only)

```mermaid
flowchart TD
    NAV["Navbar.jsx: PBI QA Suite 2.0 | Home | QA Test Suite | Job History | Admin"] --> LAND["LandingPage.jsx / PbixUpload.jsx (Local PBIX Only + What We Validate + 3-Step Bar)"]
    NAV --> HIST["History.jsx (Method: All | PBIX, Status: All | Success | Failed | Cancelled)"]
    NAV --> ADMIN["AdminPortal.jsx (Admin & Enterprise Governance Control Center)"]
    LAND -->|"POST /api/pbix/upload or analyze-local"| FLASK["Local Flask Backend (routes_pbix.py)"]
    FLASK --> PARSER["PBIXParser + MQuery + DAX + Mobile + Profiler"]
    PARSER --> RB["ReportBuilder.build_json()"]
    RB -->|"page_grouped_view.pages[]: visual_count, group_count, visual_groups[], visuals[]"| UI["ReportView.jsx (Sheet -> Group -> Visual -> Direct/Indirect Measures + QA Findings)"]
```

---

## 2. Phase 1: Navbar Rename & Global Premium Styling (`Navbar.jsx`, `index.css`)

1. **Rename `SaaS Admin` → `Admin`:**
   - In `frontend/src/components/Navbar.jsx`, rename the `SaaS Admin` link label to **`Admin`**.
   - In `frontend/src/pages/AdminPortal.jsx`, update the banner title from `SaaS Admin & Enterprise Governance Control Center` to **`Admin & Enterprise Governance Control Center`**.
2. **Global Premium Glow & Animations (`frontend/src/index.css`):**
   - Add reusable utilities:
     - `.premium-card`: soft indigo/sky outer glow on hover (`box-shadow: 0 10px 30px -10px rgba(79, 70, 229, 0.18)`), smooth `transition-all duration-300`, and gentle lift (`hover:-translate-y-0.5`).
     - `.glow-border`: subtle animated gradient/indigo ring on primary dropzones and active cards.

---

## 3. Phase 2: Local PBIX Landing & Upload Experience (`LandingPage.jsx`, `PbixUpload.jsx`, `History.jsx`)

1. **Hide Power BI Service Everywhere in UI:**
   - In `LandingPage.jsx`, set `const SHOW_POWERBI_SERVICE = false;` and hide the Power BI Service card.
   - In `History.jsx`, hide the `Service` method filter button so only **`All`** and **`PBIX`** appear under `Method`, alongside `Status` filters (`All`, `Success`, `Failed`, `Cancelled`).
2. **Larger, Detailed Local PBIX Upload Hero (`LandingPage.jsx` & `PbixUpload.jsx`):**
   - Display a `Local PBIX Analysis (Offline)` badge and **Power BI Report Quality Assurance** header.
   - Render a **large, glowing `.pbix` upload dropzone** (`Select .pbix File`, `Supported format: .pbix | Maximum size: 200 MB`) alongside a right-side **What We Validate** panel (`DAX Analysis`, `Power Query (M)`, `Font Consistency`, `Visual Alignment`, `Mobile Layout`, `SE / FE Profiler`, `Export Validation`).
   - Include a 3-step bottom bar: `1. Upload PBIX` → `2. Auto Analyze` → `3. Get Detailed Report`.

---

## 4. Phase 3: Backend Sheet → Group → Visual JSON (`backend/core/report_builder.py` & `routes_jobs.py`)

Inside `ReportBuilder.build_json(...)`, for each visible page in `layout.get("sections", [])`:
1. **Visuals & Visual Groups:**
   - Detect `singleVisualGroup` / `parentGroupName` on `visualContainers` to compute `visual_count` (non-group visuals), `group_count`, and `visual_groups[]`.
   - Extract `visual_id`, `visual_title`, `visual_type`, and `group_id` per visual.
2. **Direct & Indirect Measures + Columns:**
   - Scan each visual's `config` and `filters` (`Property`, `queryRef`, `displayName`, `Column`) to identify `direct_measures` (matching `dax_measures`) and `columns`.
   - Build `measure_deps[m_name] -> set(referenced_measures)` from `dax_measures` expressions and traverse (BFS/DFS with cycle guard) from `direct_measures` to compute `indirect_measures`.
3. **Attach Per-Visual Findings:**
   - Match violations to each visual by `visual_id` or by target/message referencing `visual_title`, `direct_measures`, or `indirect_measures`.
4. **Backward Compatibility:**
   - Keep `dax_results`, `visual_results`, and `page_level_results` intact on every page object.
   - In `backend/api/routes_jobs.py` (`get_job_result`), pass `dax_measures` if available so `indirect_measures` also populates on historical jobs.

---

## 5. Phase 4: Results UI (`ReportView.jsx`) & Admin Portal Polish (`AdminPortal.jsx`)

1. **Report Results – Sheet Analysis (`frontend/src/pages/ReportView.jsx`):**
   - **Top Header:** `Report Results – Sheet Analysis` with `Excel Report`, `PDF Report`, and `Re-run Analysis` buttons.
   - **Left Sidebar:** Show `REPORT SHEETS` with each sheet's `visual_count` badge (e.g., `Sales Overview` `14`).
   - **Sheet Header Card:** Display `Page X of Y`, **`Total Visuals`**, **`Grouped Visuals`**, **`Connected Measures`**, and `Pass / Warning / Fail` pills.
   - **Filter Bar:** `All Visuals (N)`, `Grouped Only (N)`, `With Issues Only (N)` + `Expand All` / `Collapse All`.
   - **Visual Group Accordions & Visual Cards:**
     - Group headers (e.g., `Group 1: Sales Performance (3 Visuals)`) with group pass/warning/fail pills.
     - Each Visual Card displays: Visual Title + Type badge + Status pill, **`Direct Measures`**, **`Indirect Measures`**, **`Columns`** chips, and its **`QA Findings`** checklist.
   - Keep existing `renderContainerCard` as fallback when `page.visuals` is empty.
2. **Admin Portal (`frontend/src/pages/AdminPortal.jsx`):**
   - Apply `.premium-card` styling to the Governance & Compliance Scorecard, RBAC summary card (`+ Add User`), and Governance Controls toggle panel.

---

## 6. Verification

```powershell
# 1. Backend tests
python -m pytest -v backend/tests

# 2. Frontend production build
cd frontend
npm run build
```

Verify in the app using `test_samples/Mistaken_QA_Violations_Report.pbix` and `test_samples/Large_Enterprise_Sales_Report.pbix` that all 4 updated views match the design and all existing exports/tests pass.
