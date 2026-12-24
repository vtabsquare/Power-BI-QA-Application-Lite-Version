import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useEdition } from '../lib/edition.jsx';
import DesktopDownloadButton from '../components/DesktopDownload';
import DemoGuidedTour from '../components/DemoGuidedTour';
import { 
  ArrowRight, ShieldCheck, CheckCircle2, Zap, FileUp, 
  Layers, BarChart3, Database, FileText, CheckCheck, PlayCircle, Sparkles,
  Code2, Monitor, ListChecks, UploadCloud, ChevronRight, Search, ClipboardCheck, Shield, Info,
  Type, Gauge, Download
} from 'lucide-react';

export default function Home() {
  const navigate = useNavigate();
  const { isDesktop, maxUploadMb } = useEdition();

  return (
    <div className="w-full px-4 sm:px-6 lg:px-10 py-6 space-y-16">
      {/* Hero Section with High Impact Advertising & "Enter" Button */}
      <div className="glow-border is-active rounded-3xl p-[2px] shadow-[0_20px_60px_-15px_rgba(79,70,229,0.5)] transition-all duration-300 hover:shadow-[0_0_70px_rgba(99,102,241,0.55)]">
        <div className="relative overflow-hidden rounded-[22px] bg-gradient-to-br from-[#1b1a55] via-[#2b2270] to-[#3f217a] text-white p-7 sm:p-10 lg:p-12">
          {/* Ambient neon orbs & flowing wave */}
          <div className="pointer-events-none absolute -top-24 -right-24 h-96 w-96 rounded-full bg-fuchsia-500/20 blur-3xl animate-pulse" />
          <div className="pointer-events-none absolute -bottom-24 -left-24 h-80 w-80 rounded-full bg-cyan-500/15 blur-3xl animate-pulse" />
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full opacity-35"
            viewBox="0 0 1200 500"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="heroWave1" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity="0" />
                <stop offset="45%" stopColor="#818cf8" stopOpacity="0.6" />
                <stop offset="80%" stopColor="#c084fc" stopOpacity="0.7" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d="M0,370 C240,290 420,440 690,340 C920,255 1060,310 1200,220" fill="none" stroke="url(#heroWave1)" strokeWidth="2.5" />
            <path d="M0,410 C280,330 480,460 760,360 C960,290 1090,335 1200,260" fill="none" stroke="url(#heroWave1)" strokeWidth="1.5" opacity="0.6" />
          </svg>

          <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            {/* Left Copy & Actions */}
            <div className="lg:col-span-7 space-y-5">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-indigo-500/20 border border-indigo-400/35 text-indigo-200 text-xs font-semibold tracking-wide backdrop-blur-sm shadow-[0_0_20px_rgba(99,102,241,0.25)]">
                <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
                <span>Enterprise BI QA Pro 2.0</span>
              </div>

              <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.12] text-white">
                Automated Quality Assurance{' '}
                <span className="block mt-1">
                  <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 via-sky-300 to-cyan-300">
                    Reports
                  </span>
                </span>
              </h1>

              <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-2xl font-normal">
                Eliminate manual report auditing. Instantly scan DAX formulas, Power Query step naming, visual font styling, unused model assets, and cloud service export reliability with 15+ automated test categories.
              </p>

              {/* Prominent Enter Button */}
              <div className="pt-2 flex flex-wrap items-center gap-3.5">
                <button
                  data-tour="enter-qa-suite"
                  onClick={() => navigate('/landing')}
                  className="px-7 py-3.5 bg-gradient-to-r from-indigo-500 via-violet-500 to-purple-600 hover:from-indigo-400 hover:via-violet-500 hover:to-purple-500 text-white font-bold text-sm sm:text-base rounded-xl shadow-[0_0_28px_rgba(124,58,237,0.45)] hover:shadow-[0_0_40px_rgba(124,58,237,0.7)] hover:-translate-y-0.5 active:scale-[0.98] transition-all flex items-center gap-2.5 group cursor-pointer"
                >
                  <PlayCircle className="h-4 w-4 text-white/90" />
                  <span>Enter QA Testing Suite</span>
                  <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                </button>
                {!isDesktop && (
                  <DesktopDownloadButton className="flex items-center gap-2 rounded-xl border border-indigo-400/40 bg-indigo-950/60 px-6 py-3.5 text-sm sm:text-base font-bold text-white backdrop-blur-sm transition-all hover:bg-indigo-500/20 hover:border-indigo-300/70 hover:-translate-y-0.5 hover:shadow-[0_0_24px_rgba(99,102,241,0.35)]">
                    Download Desktop App
                  </DesktopDownloadButton>
                )}
              </div>
              {!isDesktop && (
                <p className="flex items-center gap-2 text-xs sm:text-sm text-slate-300">
                  <Info className="h-4 w-4 text-indigo-300 shrink-0" />
                  <span>Web Lite checks .pbix files up to {maxUploadMb} MB. Use the desktop app for larger files.</span>
                </p>
              )}
            </div>

            {/* Right Neon Laptop Visual & Floating Tiles */}
            <div className="lg:col-span-5 relative flex items-center justify-center py-4">
              <div className="relative w-full max-w-[360px] flex items-center justify-center">
                {/* Floating Icon Tiles Left */}
                <div className="hidden sm:flex flex-col gap-3 -mr-3 z-20">
                  <div className="flex flex-col items-center justify-center w-14 h-12 rounded-xl bg-indigo-950/85 border border-indigo-400/40 backdrop-blur-md shadow-[0_0_20px_rgba(99,102,241,0.3)] hover:scale-110 hover:border-cyan-400/70 transition-all">
                    <Code2 className="h-3.5 w-3.5 text-cyan-300" />
                    <span className="text-[10px] font-bold text-indigo-100 mt-0.5">DAX</span>
                  </div>
                  <div className="flex flex-col items-center justify-center w-14 h-12 rounded-xl bg-indigo-950/85 border border-indigo-400/40 backdrop-blur-md shadow-[0_0_20px_rgba(99,102,241,0.3)] -translate-x-3 hover:scale-110 hover:border-cyan-400/70 transition-all">
                    <Database className="h-3.5 w-3.5 text-sky-300" />
                    <span className="text-[10px] font-bold text-indigo-100 mt-0.5">PQ</span>
                  </div>
                  <div className="flex items-center justify-center w-14 h-12 rounded-xl bg-indigo-950/85 border border-indigo-400/40 backdrop-blur-md shadow-[0_0_20px_rgba(99,102,241,0.3)] hover:scale-110 hover:border-cyan-400/70 transition-all">
                    <BarChart3 className="h-4 w-4 text-indigo-300" />
                  </div>
                </div>

                {/* Glowing Laptop Centerpiece */}
                <div className="relative z-10 flex flex-col items-center">
                  <div className="relative w-52 sm:w-56 rounded-t-xl border-2 border-indigo-400/60 bg-gradient-to-b from-[#131b4a] to-[#0a0f2e] p-4 shadow-[0_0_45px_rgba(124,58,237,0.5)]">
                    <div className="flex flex-col items-center justify-center py-3 text-center">
                      {/* BIQA Pro Logo Icon */}
                      <div className="mb-2.5 flex h-11 w-11 items-center justify-center rounded-xl bg-[#071f33] border border-emerald-400/40 shadow-[0_0_16px_rgba(16,185,129,0.45)]">
                        <svg viewBox="0 0 64 64" className="h-8 w-8" fill="none">
                          <circle cx="30" cy="34" r="14" stroke="#ffffff" strokeWidth="6" strokeLinecap="round" strokeDasharray="76 20" strokeDashoffset="8" />
                          <path d="M27 33 L33 41 L47 19" stroke="#10b981" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </div>
                      <div className="text-sm font-extrabold text-white leading-tight">BI QA <span className="text-emerald-400">Pro</span></div>
                    </div>
                    {/* Glowing Shield Badge */}
                    <div className="absolute -bottom-3 -right-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-cyan-400 border-2 border-white/60 shadow-[0_0_25px_rgba(56,189,248,0.7)]">
                      <ShieldCheck className="h-6 w-6 text-white" />
                    </div>
                  </div>
                  {/* Laptop Base */}
                  <div className="h-2.5 w-60 sm:w-64 rounded-b-xl bg-gradient-to-r from-slate-400 via-slate-200 to-slate-400 shadow-lg" />
                  {/* Glowing Neon Platform Ring */}
                  <div className="mt-1 h-3 w-64 sm:w-72 rounded-full bg-gradient-to-r from-indigo-500/0 via-cyan-400/70 to-purple-500/0 blur-[2px] shadow-[0_0_25px_rgba(56,189,248,0.65)]" />
                </div>

                {/* Floating Icon Tiles Right */}
                <div className="hidden sm:flex flex-col gap-3 -ml-2 z-20">
                  <div className="flex items-center justify-center w-14 h-12 rounded-xl bg-indigo-950/85 border border-purple-400/40 backdrop-blur-md shadow-[0_0_20px_rgba(168,85,247,0.3)] hover:scale-110 hover:border-purple-300/70 transition-all">
                    <Monitor className="h-4 w-4 text-purple-300" />
                  </div>
                  <div className="flex items-center justify-center w-14 h-12 rounded-xl bg-indigo-950/85 border border-purple-400/40 backdrop-blur-md shadow-[0_0_20px_rgba(168,85,247,0.3)] translate-x-3 hover:scale-110 hover:border-purple-300/70 transition-all">
                    <ListChecks className="h-4 w-4 text-indigo-200" />
                  </div>
                  <div className="flex items-center justify-center w-14 h-12 rounded-xl bg-indigo-950/85 border border-purple-400/40 backdrop-blur-md shadow-[0_0_20px_rgba(168,85,247,0.3)] hover:scale-110 hover:border-purple-300/70 transition-all">
                    <UploadCloud className="h-4 w-4 text-cyan-300" />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Quick Highlights Bar */}
          <div className="relative z-10 mt-8 rounded-2xl border border-indigo-300/30 bg-white/[0.08] backdrop-blur-md p-2 shadow-[inset_0_1px_1px_rgba(255,255,255,0.12)]">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              <div className="flex items-center gap-3.5 rounded-xl px-4 py-3 border border-transparent hover:border-indigo-400/40 hover:bg-indigo-500/10 hover:-translate-y-0.5 hover:shadow-[0_0_20px_rgba(99,102,241,0.25)] transition-all duration-300">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/20 border border-indigo-400/30 text-indigo-300">
                  <ClipboardCheck className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xl sm:text-2xl font-extrabold text-white leading-none">15+</div>
                  <div className="text-[11px] sm:text-xs text-slate-300 mt-1">Automated QA Audits</div>
                </div>
              </div>

              <div className="flex items-center gap-3.5 rounded-xl px-4 py-3 border border-transparent hover:border-purple-400/40 hover:bg-purple-500/10 hover:-translate-y-0.5 hover:shadow-[0_0_20px_rgba(168,85,247,0.25)] transition-all duration-300">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-500/20 border border-purple-400/30 text-purple-300">
                  <Layers className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xl sm:text-2xl font-extrabold text-indigo-200 leading-none">100%</div>
                  <div className="text-[11px] sm:text-xs text-slate-300 mt-1">Static &amp; Cloud Coverage</div>
                </div>
              </div>

              <div className="flex items-center gap-3.5 rounded-xl px-4 py-3 border border-transparent hover:border-sky-400/40 hover:bg-sky-500/10 hover:-translate-y-0.5 hover:shadow-[0_0_20px_rgba(56,189,248,0.25)] transition-all duration-300">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/20 border border-sky-400/30 text-sky-300">
                  <Zap className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xl sm:text-2xl font-extrabold text-sky-300 leading-none">90%</div>
                  <div className="text-[11px] sm:text-xs text-slate-300 mt-1">Time Saved on QA</div>
                </div>
              </div>

              <div className="flex items-center gap-3.5 rounded-xl px-4 py-3 border border-transparent hover:border-emerald-400/40 hover:bg-emerald-500/10 hover:-translate-y-0.5 hover:shadow-[0_0_20px_rgba(16,185,129,0.25)] transition-all duration-300">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-300">
                  <Shield className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xl sm:text-2xl font-extrabold text-emerald-300 leading-none">0%</div>
                  <div className="text-[11px] sm:text-xs text-slate-300 mt-1">Data Modification Risk</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 3-Step Process Flow */}
      <div className="space-y-6">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 border border-indigo-200/80 text-indigo-700 text-xs font-semibold shadow-sm">
            <Layers className="h-3.5 w-3.5 text-indigo-600" />
            <span>QA Workflow</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
            How the{' '}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-600 to-purple-600">
              QA Suite
            </span>{' '}
            Works
          </h2>
          <p className="text-sm text-slate-600">End-to-end automated validation pipeline designed for BI developers and QA engineers.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr_auto_1fr] items-stretch gap-3 lg:gap-4">
          {/* Step 1 */}
          <div className="group bg-white/95 border border-indigo-200/80 rounded-2xl p-6 shadow-sm relative transition-all duration-300 hover:-translate-y-1.5 hover:border-indigo-400 hover:shadow-[0_14px_35px_-10px_rgba(99,102,241,0.35)] flex items-start gap-4">
            <div className="h-12 w-12 shrink-0 rounded-2xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center group-hover:bg-indigo-600 group-hover:text-white group-hover:shadow-[0_0_20px_rgba(99,102,241,0.45)] transition-all duration-300">
              <UploadCloud className="h-6 w-6" />
            </div>
            <div className="space-y-1.5">
              <span className="inline-block px-2.5 py-0.5 rounded-full bg-indigo-100/80 text-indigo-700 font-bold text-[11px]">
                01
              </span>
              <h3 className="font-bold text-slate-900 text-base">Upload PBIX</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Pick a local <strong>.pbix</strong> file and set the expected report font. {isDesktop ? 'Everything is analyzed on this PC.' : 'The uploaded file is deleted after the check.'}
              </p>
            </div>
          </div>

          {/* Connector 1 -> 2 */}
          <div className="hidden md:flex items-center justify-center">
            <div className="h-8 w-8 rounded-full bg-white border border-indigo-200 text-indigo-600 shadow-sm flex items-center justify-center">
              <ChevronRight className="h-4 w-4" />
            </div>
          </div>

          {/* Step 2 */}
          <div className="group bg-white/95 border border-slate-200 rounded-2xl p-6 shadow-sm relative transition-all duration-300 hover:-translate-y-1.5 hover:border-indigo-400 hover:shadow-[0_14px_35px_-10px_rgba(99,102,241,0.35)] flex items-start gap-4">
            <div className="h-12 w-12 shrink-0 rounded-2xl bg-violet-50 border border-violet-100 text-violet-600 flex items-center justify-center group-hover:bg-violet-600 group-hover:text-white group-hover:shadow-[0_0_20px_rgba(139,92,246,0.45)] transition-all duration-300">
              <Search className="h-6 w-6" />
            </div>
            <div className="space-y-1.5">
              <span className="inline-block px-2.5 py-0.5 rounded-full bg-violet-100/80 text-violet-700 font-bold text-[11px]">
                02
              </span>
              <h3 className="font-bold text-slate-900 text-base">Automated Deep Scan</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Our dual-engine extracts M-queries, evaluates DAX formulas, detects unused model columns, audits layout font/alignment consistency, and runs Playwright UI events.
              </p>
            </div>
          </div>

          {/* Connector 2 -> 3 */}
          <div className="hidden md:flex items-center justify-center">
            <div className="h-8 w-8 rounded-full bg-white border border-indigo-200 text-indigo-600 shadow-sm flex items-center justify-center">
              <ChevronRight className="h-4 w-4" />
            </div>
          </div>

          {/* Step 3 */}
          <div className="group bg-white/95 border border-slate-200 rounded-2xl p-6 shadow-sm relative transition-all duration-300 hover:-translate-y-1.5 hover:border-indigo-400 hover:shadow-[0_14px_35px_-10px_rgba(99,102,241,0.35)] flex items-start gap-4">
            <div className="h-12 w-12 shrink-0 rounded-2xl bg-purple-50 border border-purple-100 text-purple-600 flex items-center justify-center group-hover:bg-purple-600 group-hover:text-white group-hover:shadow-[0_0_20px_rgba(168,85,247,0.45)] transition-all duration-300">
              <Layers className="h-6 w-6" />
            </div>
            <div className="space-y-1.5">
              <span className="inline-block px-2.5 py-0.5 rounded-full bg-purple-100/80 text-purple-700 font-bold text-[11px]">
                03
              </span>
              <h3 className="font-bold text-slate-900 text-base">Actionable Left-Nav Report</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Review a structured report with Left-Side Navigation (Overview, Power Query tables, Data Model, and Sheet-Wise Visual Containers with Page Results).
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Visual Highlights & Feature Pillars */}
      <div className="space-y-7">
        <div className="text-center max-w-3xl mx-auto space-y-2">
          <div className="flex items-center justify-center gap-4">
            <span className="hidden sm:block h-[2px] w-16 bg-gradient-to-r from-transparent to-indigo-500 rounded-full" />
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
              Comprehensive{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-600 to-purple-600">
                QA Audit
              </span>{' '}
              Pillars
            </h2>
            <span className="hidden sm:block h-[2px] w-16 bg-gradient-to-l from-transparent to-purple-500 rounded-full" />
          </div>
          <p className="text-sm text-slate-600">Every aspect of your BI ecosystem verified for production readiness.</p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          <div className="group bg-white border border-slate-200 border-l-4 border-l-emerald-500 rounded-xl p-5 shadow-sm flex items-start gap-4 transition-all duration-300 hover:-translate-y-1 hover:border-emerald-300 hover:shadow-[0_12px_30px_-8px_rgba(16,185,129,0.28)]">
            <div className="h-11 w-11 shrink-0 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center group-hover:scale-105 group-hover:shadow-[0_0_16px_rgba(16,185,129,0.3)] transition-all">
              <CheckCheck className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h4 className="font-bold text-slate-900 text-sm">Formula &amp; Step Naming</h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                Checks PascalCase naming on DAX measures and verifies non-default naming on Power Query ETL transformation steps.
              </p>
            </div>
          </div>

          <div className="group bg-white border border-slate-200 border-l-4 border-l-indigo-500 rounded-xl p-5 shadow-sm flex items-start gap-4 transition-all duration-300 hover:-translate-y-1 hover:border-indigo-300 hover:shadow-[0_12px_30px_-8px_rgba(99,102,241,0.3)]">
            <div className="h-11 w-11 shrink-0 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center group-hover:scale-105 group-hover:shadow-[0_0_16px_rgba(99,102,241,0.3)] transition-all">
              <Zap className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h4 className="font-bold text-slate-900 text-sm">Font &amp; Visual Consistency</h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                Matches all visual headers and value/data labels against your expected font standard (e.g. Segoe UI, Calibri, Arial).
              </p>
            </div>
          </div>

          <div className="group bg-white border border-slate-200 border-l-4 border-l-sky-500 rounded-xl p-5 shadow-sm flex items-start gap-4 transition-all duration-300 hover:-translate-y-1 hover:border-sky-300 hover:shadow-[0_12px_30px_-8px_rgba(14,165,233,0.28)]">
            <div className="h-11 w-11 shrink-0 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center group-hover:scale-105 group-hover:shadow-[0_0_16px_rgba(14,165,233,0.3)] transition-all">
              <Database className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h4 className="font-bold text-slate-900 text-sm">Model &amp; Unused Assets</h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                Scans dataset relationships, bi-directional cross filters, unused columns, and unreferenced DAX measures.
              </p>
            </div>
          </div>

          <div className="group bg-white border border-slate-200 border-l-4 border-l-purple-500 rounded-xl p-5 shadow-sm flex items-start gap-4 transition-all duration-300 hover:-translate-y-1 hover:border-purple-300 hover:shadow-[0_12px_30px_-8px_rgba(168,85,247,0.28)]">
            <div className="h-11 w-11 shrink-0 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center group-hover:scale-105 group-hover:shadow-[0_0_16px_rgba(168,85,247,0.3)] transition-all">
              <Layers className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h4 className="font-bold text-slate-900 text-sm">Page &amp; Visual Containers</h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                Visualizes pass/fail findings broken down page-by-page, visual-by-visual, and concludes with overall page health scores.
              </p>
            </div>
          </div>

          <div className="group bg-white border border-slate-200 border-l-4 border-l-amber-500 rounded-xl p-5 shadow-sm flex items-start gap-4 transition-all duration-300 hover:-translate-y-1 hover:border-amber-300 hover:shadow-[0_12px_30px_-8px_rgba(245,158,11,0.28)]">
            <div className="h-11 w-11 shrink-0 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center group-hover:scale-105 group-hover:shadow-[0_0_16px_rgba(245,158,11,0.3)] transition-all">
              <PlayCircle className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h4 className="font-bold text-slate-900 text-sm">Functional UI &amp; Slicers</h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                Playwright headless browser clicks slicers, validates bookmark states, and catches broken visual interactions.
              </p>
            </div>
          </div>

          <div className="group bg-white border border-slate-200 border-l-4 border-l-rose-500 rounded-xl p-5 shadow-sm flex items-start gap-4 transition-all duration-300 hover:-translate-y-1 hover:border-rose-300 hover:shadow-[0_12px_30px_-8px_rgba(244,63,94,0.28)]">
            <div className="h-11 w-11 shrink-0 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center group-hover:scale-105 group-hover:shadow-[0_0_16px_rgba(244,63,94,0.3)] transition-all">
              <FileText className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h4 className="font-bold text-slate-900 text-sm">PDF &amp; Excel Export Audits</h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                Verifies cloud export APIs, checking underlying data extraction and rendered PDF page completeness.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom CTA Banner */}
      <div className="glow-border is-active rounded-3xl p-[2px] shadow-[0_18px_45px_-12px_rgba(79,70,229,0.45)] transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_0_60px_rgba(99,102,241,0.5)] group">
        <div className="relative overflow-hidden rounded-[22px] bg-gradient-to-br from-[#1b1a55] via-[#2b2270] to-[#3f217a] p-8 sm:p-10 text-white">
          {/* Ambient neon orbs & flowing waves */}
          <div className="pointer-events-none absolute -left-16 -bottom-16 h-56 w-56 rounded-full bg-cyan-500/15 blur-3xl animate-pulse" />
          <div className="pointer-events-none absolute -right-12 -top-12 h-56 w-56 rounded-full bg-fuchsia-500/15 blur-3xl animate-pulse" />
          <svg
            className="pointer-events-none absolute inset-x-0 bottom-0 h-24 w-full opacity-65"
            viewBox="0 0 1200 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="ctaWaveWeb" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.2" />
                <stop offset="50%" stopColor="#818cf8" stopOpacity="0.7" />
                <stop offset="100%" stopColor="#c084fc" stopOpacity="0.35" />
              </linearGradient>
            </defs>
            <path d="M0,78 C220,25 420,96 660,44 C860,2 1030,78 1200,32" fill="none" stroke="url(#ctaWaveWeb)" strokeWidth="2" />
            <path d="M0,90 C260,48 480,12 720,66 C920,104 1060,55 1200,72" fill="none" stroke="url(#ctaWaveWeb)" strokeWidth="1.2" opacity="0.6" />
          </svg>

          <div className="relative z-10 flex flex-col xl:flex-row items-center justify-between gap-8">
            {/* Left Copy & CTA */}
            <div className="max-w-lg space-y-4 text-center xl:text-left">
              <div className="space-y-1">
                <h3 className="text-2xl sm:text-3xl font-black tracking-tight text-white flex items-center justify-center xl:justify-start gap-2">
                  <Sparkles className="h-5 w-5 text-amber-400 flex-shrink-0" />
                  <span>Ready to Validate Your</span>
                </h3>
                <p className="text-2xl sm:text-3xl font-black tracking-tight bg-gradient-to-r from-cyan-300 via-indigo-400 to-fuchsia-400 bg-clip-text text-transparent">
                  Report?
                </p>
              </div>
              <p className="text-sm text-slate-300 leading-relaxed">
                Open the QA Test Suite and upload a local .pbix file to get a sheet-by-sheet validation report with detailed insights.
              </p>
              <div className="pt-1">
                <button
                  onClick={() => navigate('/landing')}
                  className="inline-flex items-center gap-2.5 rounded-full bg-gradient-to-r from-cyan-400 via-indigo-500 to-violet-600 px-7 py-3.5 text-sm font-extrabold text-white ring-1 ring-white/25 shadow-[0_0_24px_rgba(56,189,248,0.45)] transition-all duration-300 hover:scale-[1.03] hover:shadow-[0_0_34px_rgba(139,92,246,0.75)] active:scale-[0.98] cursor-pointer"
                >
                  <span>Enter QA Suite</span>
                  <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                </button>
              </div>
            </div>

            {/* Right Feature Pills + Glowing Laptop Graphic */}
            <div className="hidden lg:flex items-center gap-5" aria-hidden="true">
              {/* Left 3 pills */}
              <div className="space-y-2.5">
                {[
                  { label: 'DAX Analysis', icon: Database },
                  { label: 'Power Query (M)', icon: FileText },
                  { label: 'Visual Design', icon: BarChart3 },
                ].map(({ label, icon: Icon }) => (
                  <div
                    key={label}
                    className="flex items-center justify-between gap-3 rounded-full border border-indigo-400/35 bg-slate-900/75 px-3.5 py-1.5 text-xs font-semibold text-slate-100 shadow-sm backdrop-blur transition-all duration-300 hover:border-cyan-400/70 hover:shadow-[0_0_16px_rgba(56,189,248,0.3)]"
                  >
                    <span className="flex items-center gap-2">
                      <Icon className="h-3.5 w-3.5 text-cyan-300" />
                      {label}
                    </span>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  </div>
                ))}
              </div>

              {/* Center Glowing Laptop */}
              <div className="relative flex flex-col items-center px-3">
                <div className="relative h-32 w-48 rounded-t-xl border-2 border-indigo-300/45 bg-gradient-to-b from-[#131942] to-[#0a0f2b] p-3 shadow-[0_0_30px_rgba(99,102,241,0.35)] flex flex-col items-center justify-center">
                  <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-[#071f33] border border-emerald-400/40 shadow-[0_0_12px_rgba(16,185,129,0.4)]">
                    <svg viewBox="0 0 64 64" className="h-6 w-6" fill="none">
                      <circle cx="30" cy="34" r="14" stroke="#ffffff" strokeWidth="6" strokeLinecap="round" strokeDasharray="76 20" strokeDashoffset="8" />
                      <path d="M27 33 L33 41 L47 19" stroke="#10b981" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </div>
                  <p className="text-[11px] font-extrabold text-white leading-tight">BI QA <span className="text-emerald-400">Pro</span></p>
                  <div className="absolute -bottom-3 -right-3 flex h-11 w-9 items-center justify-center rounded-b-[45%] rounded-t-lg bg-gradient-to-b from-indigo-500 to-violet-700 text-white shadow-[0_0_18px_rgba(139,92,246,0.65)] ring-2 ring-indigo-300/50">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                </div>
                <div className="h-2.5 w-56 rounded-b-xl bg-gradient-to-r from-slate-400 via-indigo-200 to-slate-400 shadow-md" />
                <div className="mt-1 h-3 w-64 rounded-[50%] bg-gradient-to-r from-violet-500/40 via-cyan-400/50 to-violet-500/40 blur-[2px]" />
              </div>

              {/* Right 3 pills */}
              <div className="space-y-2.5">
                {[
                  { label: 'Font & Style', icon: Type },
                  { label: 'Performance', icon: Gauge },
                  { label: 'Export Checks', icon: Download },
                ].map(({ label, icon: Icon }) => (
                  <div
                    key={label}
                    className="flex items-center justify-between gap-3 rounded-full border border-indigo-400/35 bg-slate-900/75 px-3.5 py-1.5 text-xs font-semibold text-slate-100 shadow-sm backdrop-blur transition-all duration-300 hover:border-violet-400/70 hover:shadow-[0_0_16px_rgba(167,139,250,0.3)]"
                  >
                    <span className="flex items-center gap-2">
                      <Icon className="h-3.5 w-3.5 text-violet-300" />
                      {label}
                    </span>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
      <DemoGuidedTour page="home" />
    </div>
  );
}
