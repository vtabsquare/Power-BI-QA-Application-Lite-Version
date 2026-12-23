import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { Loader2, AlertCircle, CheckCircle2, XCircle, Clock, AlertTriangle, Ban, Copy, Check, Settings, ChevronRight, Zap, Square } from 'lucide-react';

export default function JobStatus() {
  const { jobId } = useParams();
  const navigate = useNavigate();

  const [status, setStatus] = useState('queued'); // queued, running, complete, failed, cancelled
  const [stageLabel, setStageLabel] = useState('Queued');
  const [progress, setProgress] = useState(0);
  const [currentStep, setCurrentStep] = useState('Queued...');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [etaSeconds, setEtaSeconds] = useState(null);
  const [etaStatus, setEtaStatus] = useState('calculating');
  const [completedUnits, setCompletedUnits] = useState(0);
  const [totalUnits, setTotalUnits] = useState(0);
  const [isStalled, setIsStalled] = useState(false);
  const [secondsSinceUpdate, setSecondsSinceUpdate] = useState(0);
  const [errorMsg, setErrorMsg] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [pollWarning, setPollWarning] = useState(null);
  const [copiedId, setCopiedId] = useState(false);

  const handleCopyId = () => {
    navigator.clipboard?.writeText(jobId).catch(() => {});
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1800);
  };

  const formatTimer = (seconds) => {
    const s = Math.max(0, Math.floor(seconds || 0));
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}s`;
  };

  useEffect(() => {
    let intervalId;
    let redirectTimer;
    let active = true;

    const pollStatus = async () => {
      try {
        const response = await axios.get(`/api/jobs/${jobId}/status`);
        if (!active) return;
        const data = response.data;
        setPollWarning(null);

        setStatus(data.status);
        setStageLabel(data.stage_label || data.stage || data.status);
        setProgress((prev) => (data.status === 'complete' ? 100 : Math.max(prev, data.progress ?? 0)));
        setCurrentStep(data.current_step || 'Processing...');
        setElapsedSeconds(data.elapsed_seconds ?? 0);
        setEtaSeconds(data.eta_seconds ?? null);
        setEtaStatus(data.eta_status || 'calculating');
        setCompletedUnits(data.completed_units ?? 0);
        setTotalUnits(data.total_units ?? 0);
        setIsStalled(Boolean(data.is_stalled));
        setSecondsSinceUpdate(data.seconds_since_update ?? 0);

        if (['complete', 'failed', 'cancelled'].includes(data.status)) {
          // Best-effort cloud sync (Supabase PostgREST + RLS); a no-op when disabled or offline.
          axios.post('/api/sync/pending').catch(() => {});
        }
        if (data.status === 'complete') {
          clearInterval(intervalId);
          redirectTimer = setTimeout(() => {
            if (active) navigate(`/jobs/${jobId}/report`);
          }, 1200);
        } else if (data.status === 'failed' || data.status === 'cancelled') {
          clearInterval(intervalId);
          setErrorMsg(data.current_step || (data.status === 'cancelled' ? 'Job was cancelled.' : 'Job execution failed.'));
        }
      } catch (err) {
        if (!active) return;
        console.error(err);
        setPollWarning('Temporary connection issue while polling backend. Retrying...');
      }
    };

    pollStatus();
    intervalId = setInterval(pollStatus, 2000);

    return () => {
      active = false;
      clearInterval(intervalId);
      if (redirectTimer) clearTimeout(redirectTimer);
    };
  }, [jobId, navigate]);

  // Smooth 1-second live ticker synced with backend elapsed_seconds & eta_seconds
  useEffect(() => {
    if (!['queued', 'running'].includes(status) || isStalled) return;
    const tickId = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
      setEtaSeconds((prev) => (prev !== null && prev > 1 ? prev - 1 : prev));
    }, 1000);
    return () => clearInterval(tickId);
  }, [status, isStalled]);

  const handleCancelJob = async () => {
    setCancelling(true);
    try {
      await axios.post(`/api/jobs/${jobId}/cancel`);
      setCurrentStep('Cancellation requested...');
    } catch (err) {
      console.error(err);
      setPollWarning('Could not send cancellation request.');
    } finally {
      setCancelling(false);
    }
  };

  const renderEtaBadge = () => {
    if (status === 'complete') {
      return (
        <span className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-mono font-bold bg-emerald-50 border border-emerald-300 text-emerald-700 shadow-[0_0_15px_rgba(16,185,129,0.18)]">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Completed in {formatTimer(elapsedSeconds)}
        </span>
      );
    }
    if (status === 'failed') {
      return (
        <span className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-mono font-bold bg-rose-50 border border-rose-300 text-rose-700">
          <XCircle className="h-3.5 w-3.5" />
          Failed after {formatTimer(elapsedSeconds)}
        </span>
      );
    }
    if (status === 'cancelled') {
      return (
        <span className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-mono font-bold bg-slate-100 border border-slate-300 text-slate-700">
          <Ban className="h-3.5 w-3.5" />
          Cancelled after {formatTimer(elapsedSeconds)}
        </span>
      );
    }
    if (isStalled) {
      return (
        <span className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-mono font-bold bg-amber-50 border border-amber-300 text-amber-800">
          <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
          Possible stall — no backend heartbeat ({secondsSinceUpdate}s)
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-mono font-bold bg-indigo-50/90 border border-indigo-200 text-indigo-800 shadow-[0_0_16px_rgba(99,102,241,0.15)]">
        <Clock className="h-3.5 w-3.5 text-indigo-600" />
        Elapsed: {formatTimer(elapsedSeconds)}
      </span>
    );
  };

  const pipelineStages = [
    { key: 'parse', label: 'Parse .pbix & Layout', min: 0 },
    { key: 'dax', label: 'DAX & Data Model', min: 25 },
    { key: 'visual', label: 'Visuals & Alignment', min: 50 },
    { key: 'export', label: 'Performance & Exports', min: 75 },
    { key: 'report', label: 'Compile QA Report', min: 95 },
  ];

  const activeStageIdx = status === 'complete'
    ? pipelineStages.length
    : pipelineStages.reduce((acc, s, idx) => (progress >= s.min ? idx : acc), 0);

  return (
    <div className="min-h-[calc(100vh-11rem)] flex items-center justify-center px-4 py-8 bg-gradient-to-br from-slate-100 via-indigo-50/40 to-violet-50/50">
      <div className={`w-full max-w-4xl rounded-3xl transition-all duration-300 hover:-translate-y-0.5 shadow-[0_18px_50px_-15px_rgba(99,102,241,0.28)] hover:shadow-[0_0_55px_rgba(99,102,241,0.38)] ${status === 'running' || status === 'queued' ? 'glow-border is-active p-[2px]' : 'p-[1.5px] bg-gradient-to-r from-indigo-400/50 via-violet-400/50 to-cyan-400/50'}`}>
        <div className="relative overflow-hidden rounded-[22px] bg-gradient-to-br from-white via-indigo-50/60 to-purple-50/70 p-6 sm:p-10 text-center text-slate-900 shadow-xl">
          {/* Flowing soft neon top & bottom waves */}
          <svg
            className="pointer-events-none absolute inset-x-0 top-0 h-32 w-full opacity-50"
            viewBox="0 0 900 130"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="jobNeonTopWeb" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.2" />
                <stop offset="50%" stopColor="#818cf8" stopOpacity="0.55" />
                <stop offset="100%" stopColor="#c084fc" stopOpacity="0.3" />
              </linearGradient>
            </defs>
            <path d="M0,45 C190,105 340,12 540,68 C700,112 810,30 900,58" fill="none" stroke="url(#jobNeonTopWeb)" strokeWidth="2" />
            <path d="M0,68 C210,15 390,95 610,42 C750,12 835,64 900,40" fill="none" stroke="url(#jobNeonTopWeb)" strokeWidth="1.2" opacity="0.6" />
          </svg>
          <svg
            className="pointer-events-none absolute inset-x-0 bottom-0 h-28 w-full opacity-45"
            viewBox="0 0 900 110"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path d="M0,75 C180,25 380,102 580,45 C720,8 825,65 900,32" fill="none" stroke="url(#jobNeonTopWeb)" strokeWidth="1.8" />
          </svg>
          <div className="pointer-events-none absolute -left-16 top-10 h-48 w-48 rounded-full bg-cyan-200/35 blur-3xl animate-pulse" />
          <div className="pointer-events-none absolute -right-16 bottom-10 h-48 w-48 rounded-full bg-fuchsia-200/30 blur-3xl animate-pulse" />

          <div className="relative z-10">
            {/* State Icon */}
            <div className="flex justify-center mb-4">
              {(status === 'queued' || status === 'running') && (
                <div className="relative flex h-20 w-20 items-center justify-center">
                  <span className="absolute inset-0 rounded-full bg-indigo-300/35 blur-md animate-pulse" />
                  <span className="absolute inset-0 rounded-full bg-gradient-to-tr from-cyan-400 via-indigo-500 to-fuchsia-500 p-[3px] animate-spin" style={{ animationDuration: '2.4s' }}>
                    <span className="block h-full w-full rounded-full bg-white" />
                  </span>
                  <div className="relative flex h-14 w-14 items-end justify-center gap-1 pb-3.5 rounded-full bg-indigo-50/90 shadow-inner border border-indigo-100">
                    <span className="w-2 h-3 rounded-t-sm bg-amber-300" />
                    <span className="w-2 h-5 rounded-t-sm bg-amber-400" />
                    <span className="w-2 h-7 rounded-t-sm bg-orange-500" />
                  </div>
                </div>
              )}
              {status === 'complete' && (
                <div className="h-18 w-18 bg-emerald-50 border border-emerald-200 text-emerald-600 rounded-full flex items-center justify-center shadow-[0_0_24px_rgba(16,185,129,0.25)]">
                  <CheckCircle2 className="h-9 w-9 text-emerald-500" />
                </div>
              )}
              {status === 'failed' && (
                <div className="h-18 w-18 bg-rose-50 border border-rose-200 text-rose-600 rounded-full flex items-center justify-center shadow-[0_0_24px_rgba(244,63,94,0.25)]">
                  <XCircle className="h-9 w-9 text-rose-500" />
                </div>
              )}
              {status === 'cancelled' && (
                <div className="h-18 w-18 bg-slate-100 border border-slate-200 text-slate-600 rounded-full flex items-center justify-center">
                  <Ban className="h-9 w-9 text-slate-500" />
                </div>
              )}
            </div>

            {/* Stage & Title */}
            <div className="mb-2">
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-indigo-100/90 text-indigo-800 border border-indigo-300/70 shadow-sm">
                <Zap className="h-3 w-3 text-indigo-600" />
                {stageLabel}
              </span>
            </div>
            <h2 className="text-2xl sm:text-[1.75rem] font-black tracking-tight text-slate-900 mb-1">
              {status === 'queued' && 'Queued for QA Execution...'}
              {status === 'running' && (
                <>
                  Executing QA{' '}
                  <span className="bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-600 bg-clip-text text-transparent">
                    Audits...
                  </span>
                </>
              )}
              {status === 'complete' && 'Analysis Complete!'}
              {status === 'failed' && 'Job Execution Failed'}
              {status === 'cancelled' && 'Job Cancelled'}
            </h2>

            <div className="flex items-center justify-center gap-1.5 text-xs font-mono text-slate-500 mb-3">
              <span className="truncate max-w-full">ID: {jobId}</span>
              <button
                type="button"
                onClick={handleCopyId}
                title="Copy Job ID"
                className="p-1 rounded hover:bg-indigo-100/70 text-slate-500 hover:text-indigo-700 transition-colors cursor-pointer"
              >
                {copiedId ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>

            <div className="flex justify-center mb-6">{renderEtaBadge()}</div>

            {/* Progress Bar */}
            <div className="space-y-2 mb-5">
              <div className="flex justify-between items-center text-xs font-bold text-slate-800">
                <span>
                  QA Progress
                  {totalUnits > 0 ? (
                    <span className="text-slate-500 font-semibold"> ({completedUnits}/{totalUnits} checks)</span>
                  ) : ''}
                </span>
                <span className="text-sm font-black text-indigo-700">{progress}%</span>
              </div>
              <div className="relative w-full bg-indigo-100/80 rounded-full h-3.5 overflow-visible border border-indigo-200/80 shadow-inner">
                <div
                  className={`relative h-full rounded-full transition-all duration-500 ${
                    status === 'failed'
                      ? 'bg-rose-500'
                      : status === 'complete'
                        ? 'bg-emerald-500 shadow-[0_0_16px_rgba(16,185,129,0.45)]'
                        : isStalled
                          ? 'bg-amber-500'
                          : 'bg-gradient-to-r from-indigo-600 via-violet-500 to-cyan-400 shadow-[0_0_14px_rgba(99,102,241,0.45)]'
                  }`}
                  style={{ width: `${progress}%` }}
                >
                  {status === 'running' && !isStalled && progress > 2 && progress < 100 && (
                    <span className="absolute -right-1.5 top-1/2 -translate-y-1/2 h-4 w-4 rounded-full bg-white ring-4 ring-cyan-400/70 shadow-[0_0_14px_rgba(56,189,248,0.85)]" />
                  )}
                </div>
              </div>
            </div>

            {/* Live Step Status */}
            <div className="relative overflow-hidden rounded-2xl border border-indigo-200/90 bg-white/85 backdrop-blur p-3.5 sm:p-4 text-left mb-6 shadow-sm transition-all duration-300 hover:border-indigo-400 hover:shadow-[0_0_24px_rgba(99,102,241,0.2)] hover:-translate-y-0.5">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-[0_0_14px_rgba(124,58,237,0.35)]">
                    <Settings className={`h-5 w-5 ${status === 'running' ? 'animate-spin' : ''}`} style={{ animationDuration: '4s' }} />
                  </div>
                  <div className="min-w-0 border-l border-indigo-200/80 pl-3.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-600 block mb-0.5">
                      Current Action
                    </span>
                    <p className="text-sm font-bold text-slate-900 leading-snug break-words">{currentStep}</p>
                  </div>
                </div>
                <div className="hidden sm:flex relative h-11 w-14 flex-shrink-0 items-center justify-center" aria-hidden="true">
                  <div className="h-10 w-9 rounded-lg border border-indigo-200 bg-white shadow-sm flex flex-col items-center justify-center gap-1">
                    <span className="rounded bg-rose-500 px-1 py-0.2 text-[7px] font-black text-white">PDF</span>
                    <span className="h-0.5 w-5 rounded bg-slate-300" />
                    <span className="h-0.5 w-4 rounded bg-slate-300" />
                  </div>
                  <span className="absolute -bottom-0.5 right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500 text-white shadow ring-2 ring-white">
                    <Check className="h-2.5 w-2.5" />
                  </span>
                </div>
              </div>
            </div>

            {/* 5-Stage QA Pipeline Tracker */}
            <div className="grid grid-cols-2 sm:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr_auto_1fr] gap-2 items-stretch text-left">
              {pipelineStages.map((stage, idx) => {
                const isDone = status === 'complete' || idx < activeStageIdx;
                const isCurrent = status === 'running' && idx === activeStageIdx;
                return (
                  <React.Fragment key={stage.key}>
                    <div
                      className={`rounded-xl border p-3 transition-all duration-300 hover:-translate-y-1 ${
                        isDone
                          ? 'bg-emerald-50/90 border-emerald-300 text-emerald-900 hover:border-emerald-400 hover:shadow-[0_0_18px_rgba(16,185,129,0.25)]'
                          : isCurrent
                            ? 'bg-indigo-50/90 border-2 border-violet-500 text-slate-900 shadow-[0_0_20px_rgba(139,92,246,0.25)] hover:shadow-[0_0_28px_rgba(139,92,246,0.4)]'
                            : 'bg-white/85 border-slate-200 text-slate-500 hover:border-indigo-300 hover:text-slate-800 hover:shadow-[0_0_16px_rgba(99,102,241,0.18)]'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className={`text-[10px] font-extrabold uppercase tracking-wider ${isDone ? 'text-emerald-700' : isCurrent ? 'text-violet-700' : 'text-slate-500'}`}>
                          Step {idx + 1}
                        </span>
                        {isDone ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        ) : isCurrent ? (
                          <Loader2 className="h-4 w-4 animate-spin text-violet-600" />
                        ) : (
                          <span className="h-2 w-2 rounded-full bg-slate-300" />
                        )}
                      </div>
                      <p className="text-xs font-bold leading-tight">{stage.label}</p>
                    </div>
                    {idx < pipelineStages.length - 1 && (
                      <div className="hidden sm:flex items-center justify-center text-indigo-400" aria-hidden="true">
                        <ChevronRight className="h-4 w-4" />
                      </div>
                    )}
                  </React.Fragment>
                );
              })}
            </div>

            {pollWarning && (
              <div className="mt-4 p-2.5 bg-amber-50 border border-amber-300 rounded-lg text-amber-800 text-xs">
                {pollWarning}
              </div>
            )}

            {/* Failed / Cancelled Error Info */}
            {errorMsg && (status === 'failed' || status === 'cancelled') && (
              <div className="mt-4 p-3 bg-rose-50 border border-rose-300 rounded-lg text-rose-800 text-xs flex items-start gap-2 text-left">
                <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5 text-rose-600" />
                <div>
                  <strong className="block font-bold mb-0.5">Details:</strong>
                  <p>{errorMsg}</p>
                </div>
              </div>
            )}

            {/* Actions */}
            <div className="mt-7 flex justify-center gap-3">
              {(status === 'queued' || status === 'running') && (
                <button
                  onClick={handleCancelJob}
                  disabled={cancelling}
                  className="inline-flex items-center gap-2 px-5 py-2.5 border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold rounded-xl shadow-[0_0_14px_rgba(244,63,94,0.12)] hover:shadow-[0_0_20px_rgba(244,63,94,0.25)] transition-all cursor-pointer disabled:opacity-50"
                >
                  <Square className="h-3.5 w-3.5 fill-rose-600 text-rose-600" />
                  {cancelling ? 'Cancelling...' : 'Cancel Job'}
                </button>
              )}
              {status === 'complete' && (
                <button
                  onClick={() => navigate(`/jobs/${jobId}/report`)}
                  className="px-6 py-2.5 bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white text-xs font-bold rounded-xl shadow-[0_0_20px_rgba(139,92,246,0.35)] transition-all cursor-pointer"
                >
                  View QA Report
                </button>
              )}
              {(status === 'failed' || status === 'cancelled') && (
                <>
                  <button
                    onClick={() => navigate('/upload-pbix')}
                    className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl shadow-sm transition-all cursor-pointer"
                  >
                    Try Another File
                  </button>
                  <button
                    onClick={() => navigate('/')}
                    className="px-5 py-2.5 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl border border-slate-300 transition-all cursor-pointer"
                  >
                    Return Home
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
