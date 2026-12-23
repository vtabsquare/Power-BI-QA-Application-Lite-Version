import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useEdition } from '../lib/edition.jsx';
import { 
  ShieldCheck, Users, HardDrive, FileText, Settings, RefreshCw, 
  Trash2, Plus, CheckCircle2, AlertTriangle, Shield, Activity, 
  Lock, Server, UserCheck, Key, Database, Sliders, Check, Award,
  Cloud, ArrowUp, Play
} from 'lucide-react';

// Boolean admin settings (backend DEFAULT_SETTINGS) shown as switches on the System Overview tab.
const GOVERNANCE_CONTROLS = [
  { key: 'require_mobile_layout', label: 'Require Mobile Layout', icon: Shield },
  { key: 'auto_purge_enabled', label: 'Enable Automated Storage Retention (TTL)', icon: Database },
];

export default function AdminPortal() {
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'storage' | 'audit' | 'settings'
  const [overview, setOverview] = useState(null);
  const { isDesktop } = useEdition();
  // Web Lite is shared: users without the admin role only see their own jobs and files.
  const isAdmin = isDesktop || Boolean(overview?.is_admin);
  const place = isDesktop ? 'Local' : 'Cloud';
  const [auditLogs, setAuditLogs] = useState([]);
  const [settings, setSettings] = useState({});
  const [loading, setLoading] = useState(true);
  const [purgeLoading, setPurgeLoading] = useState(false);
  const [purgeMessage, setPurgeMessage] = useState(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [purgeDays, setPurgeDays] = useState(0);
  const [purgeTarget, setPurgeTarget] = useState('all');

  const [loadError, setLoadError] = useState(null);
  const [actionError, setActionError] = useState(null);

  const describeError = (err, fallback) =>
    err?.response?.data?.error || err?.message || fallback;

  const loadAll = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const ovRes = await axios.get('/api/admin/overview');
      setOverview(ovRes.data);
      if (!ovRes.data.is_admin) return;
      const [logRes, setRes] = await Promise.all([
        axios.get('/api/admin/audit-logs'),
        axios.get('/api/admin/settings')
      ]);
      setAuditLogs(logRes.data.audit_logs || []);
      setSettings(setRes.data.settings || {});
    } catch (err) {
      console.error("Admin portal load error:", err);
      setLoadError(describeError(err, 'Failed to load admin data.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handlePurge = async (targetOverride = null, daysOverride = null) => {
    const target = typeof targetOverride === 'string' ? targetOverride : purgeTarget;
    const days = typeof daysOverride === 'number' ? daysOverride : purgeDays;
    setPurgeLoading(true);
    setPurgeMessage(null);
    setActionError(null);
    try {
      const res = await axios.post('/api/admin/storage/purge', { days, target });
      setPurgeMessage(res.data.message || 'Purge finished.');
      await loadAll();
    } catch (err) {
      setActionError(`Storage purge failed: ${describeError(err, 'unknown error')}`);
    } finally {
      setPurgeLoading(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setActionError(null);
    try {
      const res = await axios.post('/api/admin/settings', settings);
      if (res.data.settings) setSettings(res.data.settings);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      setSaveSuccess(false);
      setActionError(`Settings were NOT saved: ${describeError(err, 'unknown error')}`);
    }
  };

  const [savingControl, setSavingControl] = useState(null);
  const toggleControl = async (key) => {
    const previous = settings[key];
    const next = { ...settings, [key]: !previous };
    setActionError(null);
    setSavingControl(key);
    setSettings(next);
    try {
      const res = await axios.post('/api/admin/settings', { [key]: !previous });
      if (res.data.settings) setSettings(res.data.settings);
    } catch (err) {
      setSettings(prev => ({ ...prev, [key]: previous }));
      setActionError(`Setting was NOT saved: ${describeError(err, 'unknown error')}`);
    } finally {
      setSavingControl(null);
    }
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeTab]);

  const storageData = overview?.storage_breakdown || emptyStorage;
  const jobSummary = overview?.job_summary || { total: 0, complete: 0, failed: 0, cancelled: 0, queued_or_running: 0 };

  return (
    <div className="max-w-7xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-8">
      {/* Top Banner */}
      <div className="glow-border is-active rounded-3xl p-[2px] shadow-[0_18px_45px_-12px_rgba(79,70,229,0.45)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_0_55px_rgba(124,58,237,0.5)]">
        <div className="relative overflow-hidden rounded-[22px] bg-gradient-to-r from-[#0c0a2e] via-[#1c1350] to-[#0f1035] px-6 py-7 sm:px-8 sm:py-8 text-white">
          {/* Ambient neon orbs & flowing purple waves */}
          <div className="pointer-events-none absolute -left-16 -bottom-16 h-56 w-56 rounded-full bg-indigo-500/20 blur-3xl animate-pulse" />
          <div className="pointer-events-none absolute left-1/2 -translate-x-1/2 -bottom-20 h-48 w-72 rounded-full bg-fuchsia-500/25 blur-3xl animate-pulse" />
          <div className="pointer-events-none absolute -right-12 -top-12 h-56 w-56 rounded-full bg-violet-500/20 blur-3xl animate-pulse" />
          <svg
            className="pointer-events-none absolute inset-x-0 bottom-0 h-20 w-full opacity-50"
            viewBox="0 0 1200 90"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="adminWaveWeb" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#818cf8" stopOpacity="0.1" />
                <stop offset="50%" stopColor="#a855f7" stopOpacity="0.7" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.15" />
              </linearGradient>
            </defs>
            <path d="M0,70 C240,20 480,85 720,38 C960,10 1080,68 1200,28" fill="none" stroke="url(#adminWaveWeb)" strokeWidth="2" />
            <path d="M0,82 C280,45 520,15 760,64 C980,85 1100,40 1200,58" fill="none" stroke="url(#adminWaveWeb)" strokeWidth="1.2" opacity="0.6" />
          </svg>

          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            {/* Left Copy */}
            <div className="max-w-xl">
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <span className="px-3 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-indigo-500/25 text-indigo-200 border border-indigo-400/35 backdrop-blur-sm">
                  {isDesktop ? 'Desktop Admin' : isAdmin ? 'Web Admin' : 'My Workspace'}
                </span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  {overview?.status === 'healthy' ? 'System Healthy' : 'Checking Status'}
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
                Admin &amp; {place} Storage Control Center
              </h1>
              <p className="text-xs sm:text-sm text-indigo-100/80 mt-2 leading-relaxed">
                {isAdmin
                  ? `Manage ${place.toLowerCase()} PBIX storage retention and cleanup, activity audit logs, QA policies, and global rule thresholds.`
                  : 'See your QA runs and clean up the report files stored for your account.'}
              </p>
            </div>

            {/* Center Glowing Cloud + Database Illustration */}
            <div className="hidden xl:flex flex-col items-center justify-center relative px-6" aria-hidden="true">
              <div className="relative flex items-center justify-center">
                <div className="absolute -bottom-2 h-6 w-44 rounded-[50%] bg-violet-500/45 blur-md" />
                <div className="relative flex items-end gap-1 z-10">
                  <div className="flex items-end -mr-3 mb-2 text-indigo-200 animate-bounce" style={{ animationDuration: '3s' }}>
                    <ArrowUp className="h-6 w-6 drop-shadow-[0_0_8px_rgba(167,139,250,0.8)]" />
                    <ArrowUp className="h-9 w-9 -ml-2 drop-shadow-[0_0_10px_rgba(192,132,252,0.9)]" />
                  </div>
                  <div className="relative">
                    <Cloud className="h-20 w-20 text-indigo-300/90 fill-indigo-400/40 drop-shadow-[0_0_24px_rgba(139,92,246,0.75)]" />
                    <div className="absolute -bottom-1 -right-2 flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-400 to-violet-600 border border-indigo-200/60 shadow-[0_0_20px_rgba(139,92,246,0.7)]">
                      <Database className="h-6 w-6 text-white" />
                    </div>
                  </div>
                </div>
              </div>
              <div className="mt-1 h-2.5 w-44 rounded-full bg-gradient-to-r from-indigo-500/0 via-violet-400/80 to-indigo-500/0 shadow-[0_0_18px_rgba(139,92,246,0.8)]" />
            </div>

            {/* Right Glass Stat Cards */}
            <div className="flex flex-wrap sm:flex-nowrap items-stretch gap-3.5">
              <div className="group flex items-center gap-4 bg-white/[0.06] backdrop-blur-md px-5 py-4 rounded-2xl border border-indigo-300/20 min-w-[165px] transition-all duration-300 hover:-translate-y-1 hover:bg-white/[0.1] hover:border-cyan-300/50 hover:shadow-[0_0_25px_rgba(56,189,248,0.28)]">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-500/20 border border-indigo-400/30 group-hover:scale-110 transition-transform">
                  <Play className="h-5 w-5 text-indigo-300 fill-indigo-400/80" />
                </div>
                <div>
                  <p className="text-[10px] uppercase font-bold tracking-wider text-indigo-200/90">Total QA Runs</p>
                  <p className="text-2xl font-black text-teal-300 leading-tight">{jobSummary.total}</p>
                  <span className="text-[10px] text-teal-200/90 font-semibold">{jobSummary.complete} Completed</span>
                </div>
              </div>

              <div className="group flex items-center gap-4 bg-white/[0.06] backdrop-blur-md px-5 py-4 rounded-2xl border border-indigo-300/20 min-w-[175px] transition-all duration-300 hover:-translate-y-1 hover:bg-white/[0.1] hover:border-violet-300/50 hover:shadow-[0_0_25px_rgba(168,85,247,0.3)]">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-500/20 border border-violet-400/30 group-hover:scale-110 transition-transform">
                  <Database className="h-5 w-5 text-violet-300" />
                </div>
                <div>
                  <p className="text-[10px] uppercase font-bold tracking-wider text-indigo-200/90">{place} Storage</p>
                  <p className="text-2xl font-black text-indigo-100 leading-tight">{storageData.total_mb} MB</p>
                  <span className="text-[10px] text-indigo-200/80 font-semibold">{storageData.percent_used}% of {storageData.max_quota_mb} MB</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {loadError && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-800 font-semibold flex items-center justify-between gap-3">
          <span>{loadError}</span>
          <button type="button" onClick={loadAll} className="px-3 py-1 bg-white border border-rose-200 rounded-lg font-bold hover:bg-rose-100 cursor-pointer">
            Retry
          </button>
        </div>
      )}

      {actionError && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-900 font-semibold">
          {actionError}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 bg-white p-2 rounded-2xl border border-slate-200 shadow-xs">
        <button
          onClick={() => setActiveTab('overview')}
          className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
            activeTab === 'overview'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Activity className="h-4 w-4" />
          System Overview &amp; Policies
        </button>
        <button
          onClick={() => setActiveTab('storage')}
          className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
            activeTab === 'storage'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <HardDrive className="h-4 w-4" />
          {place} Storage &amp; Purge ({storageData.total_mb} MB)
        </button>
        {isAdmin && <><button
          onClick={() => setActiveTab('audit')}
          className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
            activeTab === 'audit'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <FileText className="h-4 w-4" />
          Activity Audit Logs ({auditLogs.length})
        </button>
        <button
          onClick={() => setActiveTab('settings')}
          className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
            activeTab === 'settings'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Settings className="h-4 w-4" />
          Global QA Rule Thresholds
        </button></>}
      </div>

      {/* ── TAB 1: SYSTEM OVERVIEW & POLICIES ────────────────────────────────── */}
      {activeTab === 'overview' && (
        <div className={`grid gap-6 items-start ${isAdmin ? 'xl:grid-cols-[minmax(0,1fr)_380px]' : ''}`}>
          <section className="premium-card p-6 space-y-6 min-w-0">
            <header className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <Activity className="h-7 w-7 text-indigo-600 flex-shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-xl font-extrabold text-slate-900">System Health &amp; QA Execution Summary</h2>
                  <p className="text-xs text-slate-500">{isDesktop ? 'Live metrics from your local desktop backend, job database, and disk storage.' : isAdmin ? 'Live metrics from the web server, job database, and storage.' : 'Your own QA runs and stored files.'}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={loadAll}
                disabled={loading}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </header>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200">
                <span className="text-[10px] uppercase font-bold text-slate-500">Total QA Jobs</span>
                <p className="text-2xl font-black text-slate-900 mt-1">{jobSummary.total}</p>
                <span className="text-[10px] text-slate-500">{jobSummary.queued_or_running} active now</span>
              </div>
              <div className="p-4 bg-emerald-50 rounded-2xl border border-emerald-200">
                <span className="text-[10px] uppercase font-bold text-emerald-700">Completed</span>
                <p className="text-2xl font-black text-emerald-700 mt-1">{jobSummary.complete}</p>
                <span className="text-[10px] text-emerald-700">Finished cleanly</span>
              </div>
              <div className="p-4 bg-rose-50 rounded-2xl border border-rose-200">
                <span className="text-[10px] uppercase font-bold text-rose-700">Failed / Cancelled</span>
                <p className="text-2xl font-black text-rose-700 mt-1">{jobSummary.failed + jobSummary.cancelled}</p>
                <span className="text-[10px] text-rose-700">{jobSummary.failed} failed · {jobSummary.cancelled} cancelled</span>
              </div>
              <div className="p-4 bg-indigo-50 rounded-2xl border border-indigo-200">
                <span className="text-[10px] uppercase font-bold text-indigo-700">Stored Artifacts</span>
                <p className="text-2xl font-black text-indigo-700 mt-1">{overview?.total_files_stored ?? 0}</p>
                <span className="text-[10px] text-indigo-700">{storageData.total_mb} MB on disk</span>
              </div>
            </div>

            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-extrabold text-slate-900">Quick {place} Disk Cleanup</p>
                <p className="text-[11px] text-slate-500">
                  {storageData.total_mb > 0
                    ? `${storageData.total_mb} MB currently used across uploads, reports, and debug folders.`
                    : `${place} storage folders are currently clean (0 MB used).`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('storage')}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5"
              >
                <HardDrive className="h-4 w-4" />
                Manage {place} Storage
              </button>
            </div>
          </section>

          {isAdmin && <aside className="space-y-6">
            {/* QA & Storage policy switches (persisted admin settings) */}
            <section className="premium-card p-5 space-y-2">
              <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900 pb-2 border-b border-slate-100">
                <Settings className="h-5 w-5 text-indigo-600" />
                QA &amp; Storage Policies
              </h3>
              {GOVERNANCE_CONTROLS.map(({ key, label, icon: Icon }) => {
                const on = !!settings[key];
                return (
                  <div key={key} className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 last:border-0">
                    <span className="flex items-center gap-2.5 text-sm font-medium text-slate-800">
                      <Icon className="h-5 w-5 text-indigo-500" />
                      {label}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={on}
                      aria-label={label}
                      disabled={savingControl === key || loading}
                      onClick={() => toggleControl(key)}
                      className={`relative h-7 w-12 flex-shrink-0 rounded-full transition-colors disabled:opacity-60 ${on ? 'bg-emerald-500' : 'bg-slate-300'}`}
                    >
                      <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-6' : 'left-1'}`} />
                    </button>
                  </div>
                );
              })}
              <p className="pt-1 text-[11px] text-slate-500">Changes are saved immediately and recorded in the audit log.</p>
            </section>
          </aside>}
        </div>
      )}

      {/* ── TAB 3: STORAGE RETENTION & PURGE ────────────────────────────────── */}
      {activeTab === 'storage' && (
        <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-6 transition-all duration-300 hover:border-indigo-300 hover:shadow-[0_14px_40px_-10px_rgba(99,102,241,0.28)]">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <HardDrive className="h-5 w-5 text-indigo-600" />
              Automated Storage Retention & Purge Management
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Prevent server disk exhaustion by configuring automatic TTL purge policies for temporary PBIX uploads and debug screenshots.
            </p>
          </div>

          {/* Storage Meter Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex flex-col justify-between gap-2 transition-all duration-300 hover:-translate-y-1 hover:bg-white hover:border-rose-300 hover:shadow-[0_10px_26px_-6px_rgba(244,63,94,0.22)]">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-500">Total {place} Storage</span>
                <p className="text-2xl font-black text-slate-900 mt-1">{storageData.total_mb} MB</p>
                <span className="text-[10px] text-slate-500">Quota: {storageData.max_quota_mb} MB ({storageData.percent_used}% Used)</span>
              </div>
              <button
                type="button"
                onClick={() => handlePurge('all', 0)}
                disabled={purgeLoading || storageData.total_mb === 0}
                className="mt-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-rose-100 text-rose-800 hover:bg-rose-200 disabled:opacity-40 cursor-pointer transition-colors"
              >
                <Trash2 className="h-3 w-3" /> Delete All Storage
              </button>
            </div>
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex flex-col justify-between gap-2 transition-all duration-300 hover:-translate-y-1 hover:bg-white hover:border-indigo-300 hover:shadow-[0_10px_26px_-6px_rgba(99,102,241,0.25)]">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-500">Uploaded PBIX Files</span>
                <p className="text-2xl font-black text-indigo-700 mt-1">{storageData.uploads_mb} MB</p>
                <span className="text-[10px] text-slate-500">{place} folder: uploads</span>
              </div>
              <button
                type="button"
                onClick={() => handlePurge('uploads', 0)}
                disabled={purgeLoading || storageData.uploads_mb === 0}
                className="mt-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white border border-slate-200 text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 disabled:opacity-40 cursor-pointer transition-colors"
              >
                <Trash2 className="h-3 w-3" /> Delete Uploads
              </button>
            </div>
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex flex-col justify-between gap-2 transition-all duration-300 hover:-translate-y-1 hover:bg-white hover:border-emerald-300 hover:shadow-[0_10px_26px_-6px_rgba(16,185,129,0.25)]">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-500">Reports &amp; Diff Cache</span>
                <p className="text-2xl font-black text-emerald-700 mt-1">{storageData.reports_mb} MB</p>
                <span className="text-[10px] text-slate-500">{place} folder: reports</span>
              </div>
              <button
                type="button"
                onClick={() => handlePurge('reports', 0)}
                disabled={purgeLoading || storageData.reports_mb === 0}
                className="mt-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white border border-slate-200 text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 disabled:opacity-40 cursor-pointer transition-colors"
              >
                <Trash2 className="h-3 w-3" /> Delete Reports
              </button>
            </div>
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex flex-col justify-between gap-2 transition-all duration-300 hover:-translate-y-1 hover:bg-white hover:border-amber-300 hover:shadow-[0_10px_26px_-6px_rgba(245,158,11,0.25)]">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-500">Browser Trace Screenshots</span>
                <p className="text-2xl font-black text-amber-700 mt-1">{storageData.debug_mb} MB</p>
                <span className="text-[10px] text-slate-500">{place} folder: debug</span>
              </div>
              <button
                type="button"
                onClick={() => handlePurge('debug', 0)}
                disabled={purgeLoading || storageData.debug_mb === 0}
                className="mt-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white border border-slate-200 text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 disabled:opacity-40 cursor-pointer transition-colors"
              >
                <Trash2 className="h-3 w-3" /> Delete Debug
              </button>
            </div>
          </div>

          {/* 1-Click Purge Controls */}
          <div className="p-6 bg-rose-50/50 border border-rose-200 rounded-2xl space-y-4 transition-all duration-300 hover:border-rose-300 hover:shadow-[0_10px_28px_-6px_rgba(244,63,94,0.22)]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h4 className="text-sm font-extrabold text-rose-950 flex items-center gap-2">
                  <Trash2 className="h-4 w-4 text-rose-600" />
                  Execute {place} Storage Cleanup &amp; Disk Purge
                </h4>
                <p className="text-xs text-rose-800 mt-0.5">
                  Removes temporary PBIX uploads, generated report caches, and debug screenshots from {place.toLowerCase()} storage.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  value={purgeTarget}
                  onChange={e => setPurgeTarget(e.target.value)}
                  className="px-3 py-2 bg-white border border-rose-300 rounded-xl text-xs font-bold text-slate-700"
                >
                  <option value="all">All {place} Storage</option>
                  <option value="uploads">Uploaded PBIX Files</option>
                  <option value="reports">Reports &amp; Diff Cache</option>
                  <option value="debug">Debug Screenshots</option>
                </select>

                <select
                  value={purgeDays}
                  onChange={e => setPurgeDays(Number(e.target.value))}
                  className="px-3 py-2 bg-white border border-rose-300 rounded-xl text-xs font-bold text-slate-700"
                >
                  <option value={0}>Purge all files now (0 days)</option>
                  <option value={7}>Purge files &gt; 7 days old</option>
                  <option value={14}>Purge files &gt; 14 days old</option>
                  <option value={30}>Purge files &gt; 30 days old</option>
                </select>

                <button
                  onClick={() => handlePurge()}
                  disabled={purgeLoading}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {purgeLoading ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                  {purgeLoading ? 'Purging...' : 'Purge Storage Now'}
                </button>
              </div>
            </div>

            {purgeMessage && (
              <div className="p-3 bg-emerald-100 border border-emerald-300 rounded-xl text-xs text-emerald-900 font-bold flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-700 flex-shrink-0" />
                <span>{purgeMessage}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── TAB 4: SECURITY AUDIT TRAIL ────────────────────────────────────── */}
      {activeTab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <FileText className="h-5 w-5 text-indigo-600" />
                Security & Activity Audit Trail Logs
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Immutable, timestamped event records capturing all user uploads, report executions, and configuration changes.
              </p>
            </div>
            <span className="text-xs font-bold bg-slate-100 text-slate-700 px-3 py-1 rounded-full">
              Live Real-Time Stream
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100/70 text-slate-700 font-extrabold border-b border-slate-200 uppercase text-[10px] tracking-wider">
                  <th className="py-3 px-4">Timestamp (UTC)</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Target Resource</th>
                  <th className="py-3 px-4">IP Address</th>
                  <th className="py-3 px-4">Event Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/80 transition-colors font-mono">
                    <td className="py-3 px-4 text-slate-500">{log.timestamp}</td>
                    <td className="py-3 px-4 font-bold text-slate-800">{log.user}</td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded text-[10px] font-bold border border-slate-200">
                        {log.action}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-700 font-semibold">{log.target}</td>
                    <td className="py-3 px-4 text-slate-500">{log.ip_address}</td>
                    <td className="py-3 px-4 text-slate-600 text-[11px] font-sans">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── TAB 5: GLOBAL QA SETTINGS ──────────────────────────────────────── */}
      {activeTab === 'settings' && (
        <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <Settings className="h-5 w-5 text-indigo-600" />
                Global QA Rule Tolerances & Enterprise Presets
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Configure enterprise-wide QA testing standards applied to all uploaded PBIX reports.
              </p>
            </div>
            <button
              type="submit"
              className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <SaveIcon />
              Save Governance Rules
            </button>
          </div>

          {saveSuccess && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-900 font-bold flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <span>Global governance rules successfully saved and active across all tenants.</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            <div className="space-y-4">
              <h4 className="font-extrabold text-slate-800 uppercase tracking-wider text-[11px]">Visual & Mobile Standards</h4>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Default Brand Font Family</label>
                <input
                  type="text"
                  value={settings.default_font_family || 'Segoe UI'}
                  onChange={e => setSettings({ ...settings, default_font_family: e.target.value })}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Pixel Diff Regression Tolerance (% Threshold): {settings.pixel_diff_tolerance || 1.0}%
                </label>
                <input
                  type="range"
                  min="0.1"
                  max="5.0"
                  step="0.1"
                  value={settings.pixel_diff_tolerance || 1.0}
                  onChange={e => setSettings({ ...settings, pixel_diff_tolerance: Number(e.target.value) })}
                  className="w-full accent-indigo-600"
                />
                <span className="text-[10px] text-slate-500">Strictest: 0.2% | Standard Enterprise: 1.0%</span>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Minimum Mobile Tap Target Size (Pixels)</label>
                <input
                  type="number"
                  value={settings.min_touch_target_px || 44}
                  onChange={e => setSettings({ ...settings, min_touch_target_px: Number(e.target.value) })}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl"
                />
              </div>
            </div>

            <div className="space-y-4">
              <h4 className="font-extrabold text-slate-800 uppercase tracking-wider text-[11px]">DAX & Execution Safeguards</h4>
              <div>
                <label className="block font-bold text-slate-700 mb-1">DAX Engine Timeout (Seconds)</label>
                <input
                  type="number"
                  value={settings.dax_timeout_seconds || 120}
                  onChange={e => setSettings({ ...settings, dax_timeout_seconds: Number(e.target.value) })}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Max Upload File Size (MB)</label>
                <input
                  type="number"
                  value={settings.max_upload_mb || 150}
                  disabled={!isDesktop}
                  title={isDesktop ? undefined : 'Fixed by the server setting WEB_MAX_UPLOAD_MB'}
                  onChange={e => setSettings({ ...settings, max_upload_mb: Number(e.target.value) })}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl"
                />
              </div>

              <div className="pt-2 space-y-2">
                <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-800">
                  <input
                    type="checkbox"
                    checked={settings.require_mobile_layout !== false}
                    onChange={e => setSettings({ ...settings, require_mobile_layout: e.target.checked })}
                    className="rounded text-indigo-600 h-4 w-4"
                  />
                  <span>Enforce Mobile / Phone Layout Compliance as Mandatory P0 Gate</span>
                </label>
              </div>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}

function SaveIcon() {
  return <Check className="h-4 w-4" />;
}

// Shown only until the real numbers load; never substituted for a failed request.
const emptyStorage = { total_mb: 0, uploads_mb: 0, reports_mb: 0, debug_mb: 0, max_quota_mb: 2048, percent_used: 0 };
