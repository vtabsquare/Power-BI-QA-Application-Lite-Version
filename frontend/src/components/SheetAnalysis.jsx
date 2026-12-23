import React, { useMemo, useState } from 'react';
import {
  BarChart3, Layers, Code2, CheckCircle2, AlertTriangle, XCircle, ChevronDown, ChevronUp,
  ListChecks, TrendingUp, PieChart, CreditCard, Table, Sliders, Compass, FileText, LayoutGrid,
  Map as MapIcon, Gauge, Image as ImageIcon, Square, ChevronsDownUp, ChevronsUpDown, Info,
  Search, Bookmark, Zap, Sparkles, Filter,
} from 'lucide-react';

const CATEGORY_LABELS = {
  font_consistency: 'Font & style',
  visual_alignment: 'Visual alignment',
  dax_naming: 'Measure naming',
  dax_complexity: 'Measure complexity',
  dax_calculated_columns: 'Calculated column naming',
  dax_calculated_column_naming: 'Calculated column naming',
  dax_performance: 'DAX performance',
  functional: 'Functional',
  performance: 'Render performance',
  slicer_interactions: 'Slicer interaction',
  mobile_layout: 'Mobile layout',
};

const DEFAULT_PAGE_CATEGORIES = [
  { key: 'dax_naming', name: 'DAX Measure Naming' },
  { key: 'dax_calculated_columns', name: 'DAX Calculated Column Naming' },
  { key: 'dax_complexity', name: 'DAX Complexity & VAR Check' },
  { key: 'dax_performance', name: 'DAX Performance & SE/FE Engine' },
  { key: 'font_consistency', name: 'Font Consistency Check' },
  { key: 'visual_alignment', name: 'Visual Alignment Check' },
  { key: 'functional', name: 'Functional UI Testing' },
  { key: 'performance', name: 'Page Load & Render Performance' },
  { key: 'slicer_interactions', name: 'Slicer & Visual Interaction Matrix' },
];

const TYPE_LABELS = {
  tableEx: 'Table',
  pivotTable: 'Matrix',
  actionButton: 'Button',
  bookmarkNavigator: 'Bookmark Navigator',
  pageNavigator: 'Page Navigator',
  textbox: 'Text Box',
  basicShape: 'Shape',
  card: 'Card',
  cardVisual: 'Card',
  multiRowCard: 'Multi-row Card',
  kpi: 'KPI',
  slicer: 'Slicer',
};

export function visualTypeLabel(type) {
  if (!type) return 'Visual';
  if (TYPE_LABELS[type]) return TYPE_LABELS[type];
  return type
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/^./, (c) => c.toUpperCase());
}

function visualTypeIcon(type = '') {
  const t = type.toLowerCase();
  if (t.includes('line') || t.includes('area')) return TrendingUp;
  if (t.includes('pie') || t.includes('donut')) return PieChart;
  if (t.includes('bar') || t.includes('column') || t.includes('waterfall') || t.includes('funnel')) return BarChart3;
  if (t.includes('card') || t === 'kpi') return CreditCard;
  if (t.includes('table') || t.includes('matrix') || t.includes('pivot')) return Table;
  if (t.includes('slicer')) return Sliders;
  if (t.includes('bookmark')) return Bookmark;
  if (t.includes('button') || t.includes('navigator')) return Compass;
  if (t.includes('text')) return FileText;
  if (t.includes('map')) return MapIcon;
  if (t.includes('gauge')) return Gauge;
  if (t.includes('image')) return ImageIcon;
  if (t.includes('shape')) return Square;
  return LayoutGrid;
}

const isFail = (s) => s === 'fail' || s === 'error';
const statusRank = (s) => (isFail(s) ? 3 : s === 'warning' ? 2 : 1);

const isCardType = (t = '') => {
  const l = t.toLowerCase();
  return l === 'card' || l === 'multirowcard' || l === 'cardvisual' || l === 'kpi' || l.includes('card');
};
const isSlicerType = (t = '') => t.toLowerCase().includes('slicer');
const isNavOrBookmarkType = (t = '') => {
  const l = t.toLowerCase();
  return l.includes('button') || l.includes('navigator') || l.includes('bookmark');
};
const isDecorativeType = (t = '') => ['textbox', 'basicshape', 'image', 'shape'].includes(t.toLowerCase());

function cleanMeasureTarget(target = '') {
  let t = String(target || '').trim();
  for (const prefix of ['Measure:', 'Calculated Column:', 'Complex Measure:', 'Column:', 'Table:']) {
    if (t.startsWith(prefix)) {
      t = t.slice(prefix.length).trim();
    }
  }
  if (t.includes('[') && t.includes(']')) {
    return t.slice(t.lastIndexOf('[') + 1, t.lastIndexOf(']')).trim().toLowerCase();
  }
  return t.toLowerCase();
}

function isDaxCategory(cat = '') {
  return cat.startsWith('dax_') || cat === 'unused_measures';
}

const STATUS_PILL = {
  pass: { cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', icon: CheckCircle2, label: 'Pass' },
  warning: { cls: 'bg-amber-50 text-amber-700 border-amber-200', icon: AlertTriangle, label: 'Warning' },
  fail: { cls: 'bg-rose-50 text-rose-700 border-rose-200', icon: XCircle, label: 'Fail' },
};

function StatusPill({ status, count, size = 'sm' }) {
  const key = isFail(status) ? 'fail' : status === 'warning' ? 'warning' : 'pass';
  const { cls, icon: Icon, label } = STATUS_PILL[key];
  const pad = size === 'lg' ? 'px-3 py-1.5 text-sm' : 'px-2.5 py-1 text-xs';
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-lg border font-bold whitespace-nowrap ${cls} ${pad}`}>
      <Icon className={size === 'lg' ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
      {count !== undefined ? `${count} ${label}` : label}
    </span>
  );
}

function CountPills({ counts, size }) {
  if (!counts) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {counts.pass > 0 && <StatusPill status="pass" count={counts.pass} size={size} />}
      {counts.warning > 0 && <StatusPill status="warning" count={counts.warning} size={size} />}
      {counts.fail > 0 && <StatusPill status="fail" count={counts.fail} size={size} />}
    </div>
  );
}

function StatTile({ icon: Icon, value, label, tone = 'bg-indigo-50/70 text-indigo-600' }) {
  const [bg, fg] = tone.split(' ');
  return (
    <div className={`flex items-center gap-3 rounded-xl ${bg} px-4 py-2.5`}>
      <Icon className={`h-6 w-6 ${fg}`} />
      <div>
        <div className="text-xl font-extrabold leading-none text-slate-900">{value}</div>
        <div className="mt-1 text-xs font-medium text-slate-600">{label}</div>
      </div>
    </div>
  );
}

function MeasureChips({ title, items, measureStatusMap, selectedMeasure, onSelectMeasure }) {
  return (
    <div className="min-w-0">
      <p className="mb-2 text-xs font-bold text-slate-800">
        {title} ({items.length})
      </p>
      {items.length === 0 ? (
        <p className="text-xs text-slate-400">None</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {items.map((name) => {
            const info = measureStatusMap[name.toLowerCase()] || { status: 'pass', findings: [] };
            const s = info.status;
            const isSelected = selectedMeasure === name;
            const Icon = isFail(s) ? XCircle : s === 'warning' ? AlertTriangle : CheckCircle2;
            const chipTone = isFail(s)
              ? 'border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100'
              : s === 'warning'
                ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100';
            const ring = isSelected ? 'ring-2 ring-indigo-500 ring-offset-1' : '';
            return (
              <button
                key={name}
                type="button"
                onClick={() => onSelectMeasure(isSelected ? null : name)}
                title={`${name} — ${isFail(s) ? 'Fail' : s === 'warning' ? 'Warning' : 'Pass'} (click to inspect DAX)`}
                className={`inline-flex max-w-full items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer ${chipTone} ${ring}`}
              >
                <Icon className="h-3.5 w-3.5 flex-shrink-0" />
                <span className="truncate">{name}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ColumnChips({ title, items }) {
  return (
    <div className="min-w-0">
      <p className="mb-2 text-xs font-bold text-slate-800">{title} ({items.length})</p>
      {items.length === 0 ? (
        <p className="text-xs text-slate-400">None</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {items.map((name) => (
            <span key={name} title={name} className="max-w-full truncate rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700">
              {name}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

const findingKey = (f) => `${f.category}|${f.target}|${f.message}`;

function FindingLine({ finding }) {
  const s = finding.status;
  const Icon = isFail(s) ? XCircle : s === 'warning' ? AlertTriangle : CheckCircle2;
  const color = isFail(s) ? 'text-rose-600' : s === 'warning' ? 'text-amber-500' : 'text-emerald-600';
  const label = CATEGORY_LABELS[finding.category] || (finding.category || 'Check').replace(/_/g, ' ');
  const isDax = isDaxCategory(finding.category);
  const badgeCls = isDax
    ? 'bg-violet-100 text-violet-800'
    : finding.category === 'performance'
      ? 'bg-sky-100 text-sky-800'
      : 'bg-slate-100 text-slate-700';

  return (
    <li className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
      <Icon className={`mt-0.5 h-4 w-4 flex-shrink-0 ${color}`} />
      <div className="min-w-0 flex-1 text-xs space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${badgeCls}`}>{label}</span>
          {finding.target && (
            <span className="font-bold text-slate-900 truncate max-w-full" title={finding.target}>
              {finding.target}
            </span>
          )}
        </div>
        <p className="text-slate-700 leading-relaxed">{finding.message || finding.target}</p>
        {finding.suggested_fix && s !== 'pass' && (
          <p className="rounded-lg bg-indigo-50 px-2.5 py-1.5 text-[11px] font-medium text-indigo-900 border border-indigo-100">
            <span className="font-bold">Fix: </span>
            {finding.suggested_fix}
          </p>
        )}
      </div>
    </li>
  );
}

function visualCategoryBucket(v) {
  const t = (v.visual_type || '').toLowerCase();
  if (isCardType(t)) return { key: 'cards', title: 'Cards & KPIs (Visual Audits)', icon: CreditCard, order: 1 };
  if (t.includes('bar') || t.includes('column') || t.includes('waterfall') || t.includes('funnel')) {
    return { key: 'bar', title: 'Bar & Column Charts (Visual Audits)', icon: BarChart3, order: 2 };
  }
  if (t.includes('line') || t.includes('area')) {
    return { key: 'line', title: 'Line & Area Charts (Visual Audits)', icon: TrendingUp, order: 3 };
  }
  if (t.includes('pie') || t.includes('donut') || t.includes('treemap')) {
    return { key: 'pie', title: 'Pie, Donut & Treemap Charts (Visual Audits)', icon: PieChart, order: 4 };
  }
  if (t.includes('table') || t.includes('matrix') || t.includes('pivot')) {
    return { key: 'table', title: 'Tables & Matrices (Visual Audits)', icon: Table, order: 5 };
  }
  if (isSlicerType(t)) return { key: 'slicers', title: 'Slicers & Filters (Visual Audits)', icon: Sliders, order: 6 };
  if (t.includes('bookmark') || Boolean(v.has_bookmark_action)) {
    return { key: 'bookmarks', title: 'Bookmarks & State Actions', icon: Bookmark, order: 7 };
  }
  if (t.includes('button') || t.includes('navigator')) {
    return { key: 'buttons', title: 'Page Navigation & Action Buttons', icon: Compass, order: 8 };
  }
  if (t.includes('map') || t.includes('gauge')) {
    return { key: 'other_charts', title: 'Maps & Gauges (Visual Audits)', icon: MapIcon, order: 9 };
  }
  if (isDecorativeType(t)) {
    return { key: 'decorative', title: 'Images, Text & Layout Elements', icon: ImageIcon, order: 10 };
  }
  return { key: 'other', title: 'Other Visuals', icon: LayoutGrid, order: 11 };
}

function VisualCard({ visual, statusFilter, categoryFilter }) {
  const [showAllAlignment, setShowAllAlignment] = useState(false);
  const [showPassedDetails, setShowPassedDetails] = useState(false);

  const TypeIcon = visualTypeIcon(visual.visual_type);

  // Deduplicate, filter, and sort findings: Fail > Warning > Pass, non-alignment first
  const filteredFindings = useMemo(() => {
    const seen = new Set();
    const raw = (visual.findings || []).filter((f) => {
      const k = findingKey(f);
      if (seen.has(k)) return false;
      seen.add(k);
      const statusOk =
        statusFilter === 'all' ||
        (statusFilter === 'fail' ? isFail(f.status) : f.status === statusFilter);
      const catOk = categoryFilter === 'all' || f.category === categoryFilter;
      return statusOk && catOk;
    });
    return [...raw].sort((a, b) => {
      const rDiff = statusRank(b.status) - statusRank(a.status);
      if (rDiff !== 0) return rDiff;
      const aAlign = a.category === 'visual_alignment' ? 1 : 0;
      const bAlign = b.category === 'visual_alignment' ? 1 : 0;
      return aAlign - bAlign;
    });
  }, [visual.findings, statusFilter, categoryFilter]);

  const issuesOnly = filteredFindings.filter((f) => f.status !== 'pass');
  const passedOnly = filteredFindings.filter((f) => f.status === 'pass');

  // When statusFilter is 'all', show only actionable issues (Fail/Warning) by default to avoid clutter;
  // if everything passed, show a single clean summary line.
  const displayList = statusFilter === 'pass'
    ? passedOnly
    : issuesOnly.length > 0
      ? (showPassedDetails ? filteredFindings : issuesOnly)
      : [];

  const nonAlignment = displayList.filter((f) => f.category !== 'visual_alignment');
  const alignment = displayList.filter((f) => f.category === 'visual_alignment');
  const ALIGN_PREVIEW_LIMIT = 2;
  const visibleAlignment = showAllAlignment ? alignment : alignment.slice(0, ALIGN_PREVIEW_LIMIT);
  const hiddenAlignmentCount = Math.max(0, alignment.length - visibleAlignment.length);
  const visibleFindings = [...nonAlignment, ...visibleAlignment];

  return (
    <div className="grid gap-4 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_140px_minmax(0,2.2fr)] lg:items-start hover:bg-indigo-50/20 transition-colors">
      {/* Column 1: Visual Name */}
      <div className="min-w-0 space-y-1.5">
        <h4 className="min-w-0 break-words text-sm font-extrabold text-slate-900">{visual.visual_title}</h4>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
            <TypeIcon className="h-3.5 w-3.5" />
            {visualTypeLabel(visual.visual_type)}
          </span>
          {visual.visual_title === visual.fallback_title && (
            <span className="text-[11px] text-slate-400 italic">No title set</span>
          )}
        </div>
      </div>

      {/* Column 2: Status (centered) */}
      <div className="flex lg:justify-center lg:pt-0.5">
        <StatusPill status={visual.status} />
      </div>

      {/* Column 3: QA Testing */}
      <div className="min-w-0">
        {issuesOnly.length === 0 && statusFilter !== 'pass' ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/50 px-3.5 py-2.5 text-xs text-emerald-800 font-semibold">
            <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-emerald-600" />
            <span>
              {visual.findings?.length && statusFilter !== 'all'
                ? 'No findings match the active filter.'
                : 'All QA checks passed'}
            </span>
            {passedOnly.length > 0 && (
              <span className="text-[11px] font-normal text-emerald-700">
                ({passedOnly.map((p) => CATEGORY_LABELS[p.category] || p.category).filter((v, i, a) => a.indexOf(v) === i).join(' · ')})
              </span>
            )}
          </div>
        ) : visibleFindings.length === 0 ? (
          <p className="text-xs text-slate-500 py-1">No findings match the active filter.</p>
        ) : (
          <div className="space-y-2">
            <ul className="space-y-1.5">
              {visibleFindings.map((f, i) => <FindingLine key={`${findingKey(f)}-${i}`} finding={f} />)}
            </ul>
            <div className="flex flex-wrap items-center gap-2">
              {hiddenAlignmentCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAllAlignment(true)}
                  className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-1 text-xs font-bold text-amber-800 hover:bg-amber-100 transition-colors cursor-pointer"
                >
                  + {hiddenAlignmentCount} more alignment findings
                </button>
              )}
              {showAllAlignment && alignment.length > ALIGN_PREVIEW_LIMIT && (
                <button
                  type="button"
                  onClick={() => setShowAllAlignment(false)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Collapse alignment
                </button>
              )}
              {statusFilter === 'all' && issuesOnly.length > 0 && passedOnly.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowPassedDetails((v) => !v)}
                  className="text-[11px] font-semibold text-slate-500 hover:text-indigo-700 cursor-pointer"
                >
                  {showPassedDetails ? 'Hide passed checks' : `+ ${passedOnly.length} passed checks`}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Accordion({ title, subtitle, counts, open, onToggle, icon: Icon = Layers, children }) {
  return (
    <section className={`overflow-hidden rounded-2xl border bg-white shadow-sm transition-shadow ${open ? 'border-indigo-200 shadow-indigo-100' : 'border-slate-200'}`}>
      <button
        onClick={onToggle}
        aria-expanded={open}
        className={`flex w-full items-center justify-between gap-3 px-5 py-4 text-left cursor-pointer ${open ? 'bg-indigo-50/60' : 'hover:bg-slate-50'}`}
      >
        <span className="flex min-w-0 items-center gap-3">
          <Icon className="h-5 w-5 flex-shrink-0 text-indigo-600" />
          <span className="min-w-0 truncate text-base font-extrabold text-slate-900">
            {title} <span className="font-medium text-slate-600">{subtitle}</span>
          </span>
        </span>
        <span className="flex items-center gap-3">
          <CountPills counts={counts} />
          {open ? <ChevronUp className="h-5 w-5 text-slate-500" /> : <ChevronDown className="h-5 w-5 text-slate-500" />}
        </span>
      </button>
      {open && (
        <div className="border-t border-indigo-100">
          <div className="hidden lg:grid lg:grid-cols-[minmax(0,1fr)_140px_minmax(0,2.2fr)] gap-4 bg-slate-50/90 border-b border-slate-200 px-5 py-2.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
            <div>Visual Name</div>
            <div className="text-center">Status</div>
            <div>QA Testing</div>
          </div>
          <div className="divide-y divide-slate-100">{children}</div>
        </div>
      )}
    </section>
  );
}

const visualCounts = (visuals) => ({
  pass: visuals.filter((v) => v.status === 'pass').length,
  warning: visuals.filter((v) => v.status === 'warning').length,
  fail: visuals.filter((v) => isFail(v.status)).length,
});

/**
 * Sheet -> Group -> Visual view for one report page (page object from page_grouped_view.pages).
 * Includes page visual composition, DAX pass/fail inspector, quick category & severity filters,
 * and page-level performance/navigation/slicer sections.
 */
export default function SheetAnalysis({
  page,
  renderFinding,
  allCategoriesList,
  statusFilter: extStatusFilter,
  setStatusFilter: extSetStatusFilter,
  categoryFilter: extCategoryFilter,
  setCategoryFilter: extSetCategoryFilter,
  daxProfiles = [],
}) {
  const [filter, setFilter] = useState('all'); // all | grouped | issues | has_dax | cards | slicers
  const [searchQuery, setSearchQuery] = useState('');
  const [localStatusFilter, setLocalStatusFilter] = useState('all');
  const [localCategoryFilter, setLocalCategoryFilter] = useState('all');
  const [openState, setOpenState] = useState({});

  const statusFilter = extStatusFilter ?? localStatusFilter;
  const setStatusFilter = extSetStatusFilter ?? setLocalStatusFilter;
  const categoryFilter = extCategoryFilter ?? localCategoryFilter;
  const setCategoryFilter = extSetCategoryFilter ?? setLocalCategoryFilter;

  const visuals = page.visuals || [];
  const groups = page.visual_groups || [];
  const byId = useMemo(() => Object.fromEntries(visuals.map((v) => [v.visual_id, v])), [visuals]);

  const daxProfileMap = useMemo(() => {
    const map = {};
    for (const p of daxProfiles || []) {
      if (p?.name) map[String(p.name).toLowerCase()] = p;
    }
    return map;
  }, [daxProfiles]);

  // Composition breakdown (Visuals/Charts/Tables, Cards, Bookmarks, Slicers, Buttons)
  const composition = useMemo(() => {
    let cards = 0;
    let slicers = 0;
    let bookmarks = 0;
    let buttons = 0;
    let chartsTables = 0;
    for (const v of visuals) {
      const t = (v.visual_type || '').toLowerCase();
      const isBm = t.includes('bookmark') || Boolean(v.has_bookmark_action);
      if (isCardType(t)) cards++;
      else if (isSlicerType(t)) slicers++;
      else if (isBm) bookmarks++;
      else if (t.includes('button') || t.includes('navigator')) buttons++;
      else if (!isDecorativeType(t)) chartsTables++;
    }
    return { cards, slicers, bookmarks, buttons, navBookmarks: bookmarks + buttons, chartsTables };
  }, [visuals]);

  // All page-level & visual-level findings for category counts + Page Performance summary
  const allPageRawFindings = useMemo(() => {
    const seen = new Set();
    const out = [];
    for (const f of [...(page.page_level_results || []), ...(page.visual_results || []), ...(page.dax_results || [])]) {
      const k = findingKey(f);
      if (!seen.has(k)) {
        seen.add(k);
        out.push(f);
      }
    }
    return out;
  }, [page]);

  const perfSummary = useMemo(() => {
    const perf = allPageRawFindings.filter((f) => f.category === 'performance');
    if (!perf.length) return null;
    const first = perf[0];
    const timeMatch = String(first.message || '').match(/(\d+(?:\.\d+)?)\s*s\b/i);
    const worst = perf.some((f) => isFail(f.status)) ? 'fail' : perf.some((f) => f.status === 'warning') ? 'warning' : 'pass';
    return {
      status: worst,
      timing: timeMatch ? `${timeMatch[1]}s` : null,
      message: first.message,
    };
  }, [allPageRawFindings]);

  const categoriesToShow = useMemo(() => {
    const base = (allCategoriesList || DEFAULT_PAGE_CATEGORIES).filter(
      (c) => !['power_query_naming', 'data_model'].includes(c.key)
    );
    return base.map((cat) => {
      let count = 0;
      let hasFail = false;
      let hasWarn = false;
      for (const f of allPageRawFindings) {
        if (f.category === cat.key) {
          count++;
          if (isFail(f.status)) hasFail = true;
          else if (f.status === 'warning') hasWarn = true;
        }
      }
      return { ...cat, count, hasFail, hasWarn };
    });
  }, [allCategoriesList, allPageRawFindings]);

  const matchesStatus = (s) => {
    if (statusFilter === 'all') return true;
    if (statusFilter === 'fail') return isFail(s);
    return s === statusFilter;
  };
  const matchesCategory = (c) => categoryFilter === 'all' || c === categoryFilter;

  const sections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const keep = (v) => {
      const t = (v.visual_type || '').toLowerCase();
      if (filter === 'issues' && v.status === 'pass') return false;
      if (filter === 'visuals' && (isCardType(t) || isSlicerType(t) || isNavOrBookmarkType(t) || isDecorativeType(t))) return false;
      if (filter === 'cards' && !isCardType(t)) return false;
      if (filter === 'bookmarks' && !(t.includes('bookmark') || Boolean(v.has_bookmark_action))) return false;
      if (filter === 'slicers' && !isSlicerType(t)) return false;
      if (filter === 'buttons' && !(t.includes('button') || t.includes('navigator'))) return false;
      if (!matchesStatus(v.status)) {
        // Also keep if any finding on this visual matches the status filter
        const anyMatch = (v.findings || []).some((f) => matchesStatus(f.status) && matchesCategory(f.category));
        if (!anyMatch) return false;
      }
      if (categoryFilter !== 'all') {
        const anyCat = (v.findings || []).some((f) => f.category === categoryFilter && matchesStatus(f.status));
        if (!anyCat) return false;
      }
      if (q) {
        const hay = [
          v.visual_title,
          v.visual_type,
          ...(v.direct_measures || []),
          ...(v.indirect_measures || []),
          ...(v.columns || []),
          ...(v.findings || []).map((f) => `${f.target} ${f.message}`),
        ].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    };

    const out = groups.map((g, i) => {
      const members = g.visual_ids.map((id) => byId[id]).filter(Boolean);
      return {
        key: g.group_id,
        title: `Group ${i + 1}: ${g.group_name}`,
        all: members,
        shown: members.filter(keep),
      };
    });
    if (filter !== 'grouped') {
      const ungrouped = visuals.filter((v) => !v.group_id);
      const buckets = {};
      for (const v of ungrouped) {
        const b = visualCategoryBucket(v);
        if (!buckets[b.key]) {
          buckets[b.key] = { key: `type_${b.key}`, title: b.title, icon: b.icon, order: b.order, all: [], shown: [] };
        }
        buckets[b.key].all.push(v);
        if (keep(v)) buckets[b.key].shown.push(v);
      }
      const sortedBuckets = Object.values(buckets).sort((a, b) => a.order - b.order);
      out.push(...sortedBuckets);
    }
    return out.filter((s) => s.shown.length > 0);
  }, [groups, visuals, byId, filter, statusFilter, categoryFilter, searchQuery]);

  // Page-level & unattached sheet findings (including any DAX findings not bound to a single visual)
  const otherFindings = useMemo(() => {
    const attached = new Set(visuals.flatMap((v) => (v.findings || []).map(findingKey)));
    const seen = new Set();
    return [
      ...(page.page_level_results || []),
      ...(page.visual_results || []),
      ...(page.dax_results || []),
    ].filter((f) => {
      const k = findingKey(f);
      if (attached.has(k) || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [page, visuals]);

  const shownOther = useMemo(() => {
    return otherFindings.filter((f) => {
      if (filter === 'issues' && f.status === 'pass') return false;
      return matchesStatus(f.status) && matchesCategory(f.category);
    });
  }, [otherFindings, filter, statusFilter, categoryFilter]);

  const groupedPageSections = useMemo(() => {
    const perf = shownOther.filter((r) => r.category === 'performance' || (r.target || '').toLowerCase().includes('performance'));
    const nav = shownOther.filter((r) => !perf.includes(r) && ((r.target || '').toLowerCase().includes('navigation') || (r.target || '').toLowerCase().includes('bookmark') || (r.target || '').toLowerCase().includes('action')));
    const slicers = shownOther.filter((r) => !perf.includes(r) && !nav.includes(r) && (r.category === 'slicer_interactions' || (r.target || '').toLowerCase().includes('slicer')));
    const formatting = shownOther.filter((r) => !perf.includes(r) && !nav.includes(r) && !slicers.includes(r) && (r.category === 'visual_alignment' || r.category === 'font_consistency'));
    const dax = shownOther.filter((r) => !perf.includes(r) && !nav.includes(r) && !slicers.includes(r) && !formatting.includes(r) && (r.category || '').startsWith('dax'));
    const rest = shownOther.filter((r) => !perf.includes(r) && !nav.includes(r) && !slicers.includes(r) && !formatting.includes(r) && !dax.includes(r));
    return [
      { key: 'perf', title: 'Page Load & Render Performance', icon: Zap, items: perf },
      { key: 'nav', title: 'Page Navigation, Bookmarks & Action Buttons', icon: Compass, items: nav },
      { key: 'slicer', title: 'Slicers & Visual Interaction Matrix', icon: Sliders, items: slicers },
      { key: 'format', title: 'Canvas Alignment & General Visual Formatting', icon: LayoutGrid, items: formatting },
      { key: 'dax', title: 'DAX Measures & Performance Checks', icon: Code2, items: dax },
      { key: 'rest', title: 'Additional Page Checks', icon: Info, items: rest },
    ].filter((s) => s.items.length > 0);
  }, [shownOther]);

  const isOpen = (key, idx) => (openState[key] !== undefined ? openState[key] : idx === 0);
  const setAll = (value) => setOpenState(Object.fromEntries(sections.map((s) => [s.key, value])));
  const allOpen = sections.length > 0 && sections.every((s, i) => isOpen(s.key, i));

  const filters = [
    { key: 'all', label: `All (${page.visual_count ?? visuals.length})` },
    { key: 'visuals', label: `Visuals (${composition.chartsTables})` },
    { key: 'cards', label: `Cards (${composition.cards})` },
    { key: 'bookmarks', label: `Bookmarks (${composition.bookmarks})` },
    { key: 'slicers', label: `Slicers (${composition.slicers})` },
    { key: 'buttons', label: `Buttons (${composition.buttons})` },
    { key: 'issues', label: `With Issues (${page.visuals_with_issues_count ?? 0})` },
    { key: 'grouped', label: `Grouped (${page.grouped_visual_count ?? 0})` },
  ];

  return (
    <div className="space-y-5">
      {/* Sheet header + composition + performance */}
      <div className="premium-card p-5 space-y-4">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-xl bg-indigo-50">
              <BarChart3 className="h-7 w-7 text-indigo-600" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-2xl font-extrabold text-slate-900">{page.page_name}</h2>
              <p className="text-sm text-slate-600">
                Page {page.page_index ?? '?'} of {page.page_total ?? '?'}
                <span className="mx-2 text-slate-300">|</span>
                Filter by section (Visuals, Cards, Bookmarks, Slicers, Buttons) to inspect QA findings
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <StatTile icon={BarChart3} value={page.visual_count ?? visuals.length} label="Total Visuals" />
            <StatTile icon={Layers} value={page.grouped_visual_count ?? 0} label="Grouped Visuals" />
            <StatTile icon={Code2} value={page.connected_measures_count ?? 0} label="Connected Measures" />
            <CountPills counts={page.status_counts || visualCounts(visuals)} />
          </div>
        </div>

        {/* Visual Composition & Page Performance Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold uppercase tracking-wider text-slate-400 mr-1">Sheet Breakdown:</span>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
              <CreditCard className="h-3.5 w-3.5 text-indigo-600" />
              {composition.cards} Cards / KPIs
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
              <Sliders className="h-3.5 w-3.5 text-indigo-600" />
              {composition.slicers} Slicers
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
              <BarChart3 className="h-3.5 w-3.5 text-indigo-600" />
              {composition.chartsTables} Charts &amp; Tables
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
              <Bookmark className="h-3.5 w-3.5 text-indigo-600" />
              {composition.navBookmarks} Bookmarks &amp; Nav
            </span>
          </div>

          {perfSummary && (
            <button
              type="button"
              onClick={() => setCategoryFilter(categoryFilter === 'performance' ? 'all' : 'performance')}
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                isFail(perfSummary.status)
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : perfSummary.status === 'warning'
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
              title={perfSummary.message}
            >
              <Zap className="h-3.5 w-3.5" />
              Page Load &amp; Render: {perfSummary.timing || (perfSummary.status === 'pass' ? 'Optimal' : 'Needs Review')}
            </button>
          )}
        </div>
      </div>

      {/* Classic Severity + Quick Category Filter + Search */}
      <div className="premium-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Status filter */}
          <div className="inline-flex flex-wrap items-center gap-2 rounded-2xl bg-gradient-to-r from-white via-indigo-50/40 to-purple-50/40 border border-indigo-200/70 px-3 py-1.5 shadow-sm">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-indigo-900 pr-2 border-r border-indigo-200/70">
              <Filter className="h-3.5 w-3.5 text-indigo-600" />
              Status:
            </span>
            {[
              { key: 'all', label: 'All', icon: LayoutGrid, active: 'border-violet-500 bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-700 text-white shadow-[0_6px_18px_-4px_rgba(124,58,237,0.55)]', idle: 'border-indigo-200/80 bg-white text-slate-800 hover:border-indigo-400 hover:bg-indigo-50/50', iconActive: 'text-white', iconIdle: 'text-indigo-600' },
              { key: 'fail', label: 'Failed', icon: XCircle, active: 'border-rose-500 bg-gradient-to-r from-rose-500 to-pink-600 text-white shadow-[0_6px_18px_-4px_rgba(244,63,94,0.45)]', idle: 'border-rose-200 bg-rose-50/70 text-rose-900 hover:border-rose-300 hover:bg-rose-100/70', iconActive: 'text-white', iconIdle: 'text-rose-500' },
              { key: 'warning', label: 'Warnings', icon: AlertTriangle, active: 'border-amber-500 bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-[0_6px_18px_-4px_rgba(245,158,11,0.45)]', idle: 'border-amber-200 bg-amber-50/70 text-amber-900 hover:border-amber-300 hover:bg-amber-100/70', iconActive: 'text-white', iconIdle: 'text-amber-500' },
              { key: 'pass', label: 'Passed', icon: CheckCircle2, active: 'border-emerald-500 bg-gradient-to-r from-emerald-500 to-teal-500 text-white shadow-[0_6px_18px_-4px_rgba(16,185,129,0.45)]', idle: 'border-emerald-200 bg-emerald-50/70 text-emerald-900 hover:border-emerald-300 hover:bg-emerald-100/70', iconActive: 'text-white', iconIdle: 'text-emerald-600' },
            ].map((st) => {
              const isActive = statusFilter === st.key;
              const Icon = st.icon;
              return (
                <button
                  key={st.key}
                  type="button"
                  onClick={() => setStatusFilter(st.key)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1 text-xs font-bold transition-all duration-200 cursor-pointer hover:-translate-y-0.5 ${isActive ? st.active : st.idle}`}
                >
                  <Icon className={`h-3.5 w-3.5 ${isActive ? st.iconActive : st.iconIdle}`} />
                  <span>{st.label}</span>
                </button>
              );
            })}
          </div>

          {/* Search box */}
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search visual, DAX measure, or issue..."
              className="w-full rounded-xl border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none"
            />
          </div>
        </div>

        {/* Quick Category Filter */}
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 block">
            Quick Category Filter
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                categoryFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              All Categories
            </button>
            {categoriesToShow.map((cat) => {
              const isSelected = categoryFilter === cat.key;
              return (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => setCategoryFilter(isSelected ? 'all' : cat.key)}
                  disabled={cat.count === 0}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                    cat.count === 0
                      ? 'opacity-40 bg-slate-50 text-slate-400 cursor-not-allowed border border-slate-100'
                      : isSelected
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <span>{cat.name}</span>
                  {cat.count > 0 && (
                    <span className="flex items-center gap-1">
                      {cat.hasFail && <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />}
                      {cat.hasWarn && <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />}
                      {!cat.hasFail && !cat.hasWarn && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />}
                    </span>
                  )}
                  <span className="text-[11px] font-mono">({cat.count})</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Expand / Collapse All */}
      {sections.length > 0 && (
        <div className="flex justify-end">
          <button
            onClick={() => setAll(!allOpen)}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-bold text-indigo-700 hover:bg-indigo-50 cursor-pointer"
          >
            {allOpen ? <ChevronsDownUp className="h-4 w-4" /> : <ChevronsUpDown className="h-4 w-4" />}
            {allOpen ? 'Collapse All' : 'Expand All'}
          </button>
        </div>
      )}

      {/* Groups & Visuals */}
      {sections.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white py-10 text-center text-sm text-slate-500">
          {filter === 'grouped'
            ? 'This sheet has no grouped visuals.'
            : filter === 'issues'
              ? 'No visuals on this sheet match the active issue filters.'
              : 'No visuals match your current filter or search.'}
        </div>
      ) : (
        sections.map((s, idx) => (
          <Accordion
            key={s.key}
            title={s.title}
            subtitle={`(${s.shown.length}${s.shown.length !== s.all.length ? ` of ${s.all.length}` : ''} ${s.all.length === 1 ? 'Item' : 'Items'})`}
            icon={s.icon || Layers}
            counts={visualCounts(s.shown)}
            open={isOpen(s.key, idx)}
            onToggle={() => setOpenState((prev) => ({ ...prev, [s.key]: !isOpen(s.key, idx) }))}
          >
            {s.shown.map((v) => (
              <VisualCard
                key={v.visual_id}
                visual={v}
                pageDaxResults={page.dax_results}
                daxProfileMap={daxProfileMap}
                statusFilter={statusFilter}
                categoryFilter={categoryFilter}
              />
            ))}
          </Accordion>
        ))
      )}

      {/* Categorized Page-Level & Performance Sections (matching classic page view) */}
      {groupedPageSections.length > 0 && filter !== 'grouped' && (
        <div className="space-y-4">
          {groupedPageSections.map((sec) => {
            const SecIcon = sec.icon;
            const secCounts = {
              pass: sec.items.filter((i) => i.status === 'pass').length,
              warning: sec.items.filter((i) => i.status === 'warning').length,
              fail: sec.items.filter((i) => isFail(i.status)).length,
            };
            return (
              <section key={sec.key} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3">
                  <div className="flex items-center gap-2">
                    <SecIcon className="h-4 w-4 text-indigo-600" />
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                      {sec.title} ({sec.items.length})
                    </h3>
                  </div>
                  <CountPills counts={secCounts} />
                </div>
                <div className="divide-y divide-slate-100">
                  {sec.items.map((f, i) => (
                    renderFinding
                      ? <React.Fragment key={`${findingKey(f)}-${i}`}>{renderFinding(f, i)}</React.Fragment>
                      : <div key={`${findingKey(f)}-${i}`} className="p-3"><FindingLine finding={f} /></div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
