import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import {
  File, AlertCircle, Loader2, CheckCircle2, Type, Clock, ArrowLeft, Sparkles, ShieldCheck, Monitor, UploadCloud,
  FolderOpen, ListChecks, Sigma, Database, LayoutGrid, Smartphone, Activity, FileSpreadsheet, Search, BarChart3, ArrowRight, Layers,
} from 'lucide-react';
import { SHOW_POWERBI_SERVICE } from '../lib/features.js';
import { getDesktopApi } from '../lib/desktop.js';
import { useEdition } from '../lib/edition.jsx';
import DesktopDownloadButton from '../components/DesktopDownload';
import { useDemo } from '../components/ContactDemoModal';
import DemoGuidedTour from '../components/DemoGuidedTour';

export default function PbixUpload() {
  const { isDemo, demoUploadUsed, refreshDemoStatus, openContactDemo } = useDemo();
  const [file, setFile] = useState(null);
  // Desktop app: a .pbix chosen with the native dialog is analyzed in place (no upload copy).
  const [localFile, setLocalFile] = useState(null); // { path, name, size }
  const [desktopApi, setDesktopApi] = useState(null);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState(null);
  const [tooLarge, setTooLarge] = useState(false); // Web Lite size limit: offer the desktop app
  const { isDesktop, maxUploadMb } = useEdition();
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadEtaSeconds, setUploadEtaSeconds] = useState(null);
  const [expectedFont, setExpectedFont] = useState('Segoe UI');
  
  const navigate = useNavigate();
  const fileInputRef = useRef(null);
  const abortControllerRef = useRef(null);
  const uploadStartRef = useRef(null);

  // Pre-warm backend when page opens; detect the desktop shell
  useEffect(() => {
    axios.get('/api/health').catch(() => {});
    if (isDemo) refreshDemoStatus();
    let active = true;
    getDesktopApi().then((api) => { if (active) setDesktopApi(api); });
    return () => { active = false; };
  }, [isDemo, refreshDemoStatus]);

  const selected = localFile || file;

  const openPicker = async () => {
    if (uploading) return;
    if (isDemo && demoUploadUsed) {
      openContactDemo('You have already used your 1 free PBIX upload for this IP address in the Demo version. Contact our sales team for full access.');
      return;
    }
    if (desktopApi?.select_pbix_file) {
      try {
        const picked = await desktopApi.select_pbix_file();
        if (picked?.path) {
          setError(null);
          setFile(null);
          setLocalFile(picked);
        }
      } catch (err) {
        setError(`Could not open the file dialog: ${err?.message || err}`);
      }
      return;
    }
    fileInputRef.current.click();
  };

  const formatTimer = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}s`;
  };

  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      validateAndSetFile(e.dataTransfer.files[0]);
    }
  };

  const handleChange = (e) => {
    e.preventDefault();
    if (e.target.files && e.target.files[0]) {
      validateAndSetFile(e.target.files[0]);
    }
  };

  const validateAndSetFile = (selectedFile) => {
    if (isDemo && demoUploadUsed) {
      openContactDemo('You have already used your 1 free PBIX upload for this IP address in the Demo version. Contact our sales team for full access.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      setFile(null);
      return;
    }
    setError(null);
    setTooLarge(false);
    setLocalFile(null);
    if (!selectedFile.name.toLowerCase().endsWith('.pbix')) {
      setError("Invalid file format. Please select a BI QA Pro .pbix file.");
      setFile(null);
      return;
    }
    if (selectedFile.size > maxUploadMb * 1024 * 1024) {
      if (isDesktop) setError(`File exceeds the ${maxUploadMb} MB maximum upload limit.`);
      else {
        setTooLarge(true);
        if (isDemo) {
          openContactDemo(`Files larger than ${maxUploadMb} MB require the full Desktop version. Contact our sales team for full access.`);
        }
      }
      if (fileInputRef.current) fileInputRef.current.value = '';
      setFile(null);
      return;
    }
    setFile(selectedFile);
  };

  const handleCancelUpload = () => {
    if (uploading && abortControllerRef.current) {
      abortControllerRef.current.abort();
      setUploading(false);
      setUploadProgress(0);
      setUploadEtaSeconds(null);
      setError("Upload cancelled.");
    } else {
      setFile(null);
      setLocalFile(null);
      setError(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleUpload = async () => {
    if (isDemo && demoUploadUsed) {
      openContactDemo('You have already used your 1 free PBIX upload for this IP address in the Demo version. Contact our sales team for full access.');
      return;
    }
    if (!file && !localFile) return;

    if (localFile) {
      // Desktop: hand the path to the local API; the file is read straight from disk.
      setUploading(true);
      setError(null);
      setUploadProgress(100);
      setUploadEtaSeconds(0);
      try {
        const response = await axios.post('/api/pbix/analyze-local', {
          file_path: localFile.path,
          run_functional: true,
          run_pdf: true,
          run_excel: true,
          auth_mode: 'service_principal',
          expected_font: expectedFont && expectedFont.trim() ? expectedFont.trim() : undefined
        });
        navigate(`/jobs/${response.data.job_id}/status`);
      } catch (err) {
        setError(err.response?.data?.error || err.message || 'Failed to start the analysis.');
        setUploading(false);
        setUploadProgress(0);
        setUploadEtaSeconds(null);
      }
      return;
    }
    
    setUploading(true);
    setError(null);
    setUploadProgress(0);
    setUploadEtaSeconds(null);
    uploadStartRef.current = Date.now();
    abortControllerRef.current = new AbortController();
    
    const formData = new FormData();
    formData.append('file', file);
    formData.append('run_functional', 'true');
    formData.append('run_pdf', 'true');
    formData.append('run_excel', 'true');
    formData.append('auth_mode', 'service_principal');
    if (expectedFont && expectedFont.trim()) {
      formData.append('expected_font', expectedFont.trim());
    }
    
    try {
      const response = await axios.post('/api/pbix/upload', formData, {
        timeout: 240000,
        signal: abortControllerRef.current.signal,
        onUploadProgress: (progressEvent) => {
          if (progressEvent.total) {
            const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
            setUploadProgress(percentCompleted);
            const elapsedSec = (Date.now() - uploadStartRef.current) / 1000;
            if (percentCompleted < 100 && elapsedSec >= 0.5 && progressEvent.loaded > 0) {
              const rate = progressEvent.loaded / elapsedSec;
              const remainingBytes = Math.max(0, progressEvent.total - progressEvent.loaded);
              setUploadEtaSeconds(Math.max(1, Math.round(remainingBytes / rate)));
            } else if (percentCompleted >= 100) {
              setUploadEtaSeconds(0);
            }
          }
        }
      });
      
      const jobId = response.data.job_id;
      navigate(`/jobs/${jobId}/status`);
      
    } catch (err) {
      if (axios.isCancel(err) || err.name === 'CanceledError') {
        return;
      }
      console.error("Upload error:", err);
      const serverError = err.response?.data?.error || err.response?.data?.message;
      if (err.response?.data?.code === 'DEMO_UPLOAD_LIMIT') {
        refreshDemoStatus();
        setFile(null);
        openContactDemo('You have already used your 1 free PBIX upload for this IP address in the Demo version. Contact our sales team for full access.');
      } else if (err.response?.data?.code === 'WEB_LITE_SIZE_LIMIT' || (!isDesktop && err.response?.status === 413)) {
        setTooLarge(true);
        setFile(null);
        if (isDemo) {
          openContactDemo(`Files larger than ${maxUploadMb} MB require the full Desktop version. Contact our sales team for full access.`);
        }
      } else if (serverError) {
        setError(serverError);
      } else if (err.code === 'ECONNABORTED' || err.message?.includes('timeout') || err.message?.includes('Network Error')) {
        setError("Connection timeout or network error. Please try again.");
      } else {
        setError("Failed to upload file and execute tests. Please try again.");
      }
      setUploading(false);
      setUploadProgress(0);
      setUploadEtaSeconds(null);
    }
  };

  const fontPresets = ['Segoe UI', 'Calibri', 'Arial', 'DIN', 'Segoe UI Semibold', 'Georgia'];

  return (
    <div className="relative w-full overflow-hidden bg-gradient-to-br from-slate-50 via-indigo-50/40 to-violet-50/50">
      <div className="pointer-events-none absolute -left-24 top-10 h-80 w-80 rounded-full bg-sky-200/40 blur-3xl animate-pulse" />
      <div className="pointer-events-none absolute right-0 top-0 h-96 w-96 rounded-full bg-violet-200/35 blur-3xl animate-pulse" />

      <div className="relative mx-auto max-w-[1580px] px-4 py-8 sm:px-8 lg:px-10 space-y-8">
        {SHOW_POWERBI_SERVICE && (
          <button
            onClick={() => navigate('/landing')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-indigo-600 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Process Selection
          </button>
        )}

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_330px] items-start">
          {/* Hero + dropzone */}
          <div className="min-w-0 space-y-5">
            <div className="space-y-3">
              <span className="inline-flex items-center gap-2 rounded-full border border-indigo-200/80 bg-white/90 backdrop-blur px-3.5 py-1.5 text-xs font-bold text-indigo-700 shadow-sm">
                <span className={`h-2 w-2 rounded-full animate-pulse ${isDesktop ? 'bg-emerald-500' : 'bg-indigo-500'}`} />
                <Monitor className="h-3.5 w-3.5" />
                {isDesktop ? 'Local PBIX Analysis (Offline)' : 'Web Lite PBIX Analysis'}
              </span>
              <h1 className="text-3xl sm:text-[2.25rem] font-black tracking-tight text-slate-900 leading-tight">
                Quality Assurance Report
              </h1>
              <p className="text-[15px] leading-relaxed text-slate-600">
                Automated validation for your BI QA Pro (.pbix) reports. Analyze data model, DAX, Power Query,
                visual design, font standards, mobile layout and more, all in a single, detailed report.
              </p>
            </div>

            {isDemo && (
              <div
                className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs ${
                  demoUploadUsed
                    ? 'border-amber-300 bg-amber-50 text-amber-950'
                    : 'border-indigo-200 bg-indigo-50/80 text-indigo-950'
                }`}
                role="status"
              >
                <div className="space-y-0.5">
                  <span className="font-extrabold uppercase tracking-wider text-[11px]">
                    {demoUploadUsed ? 'Demo Upload Limit Reached (0 / 1 Remaining)' : 'Demo Mode (1 PBIX Upload Per IP)'}
                  </span>
                  <p className="text-slate-600">
                    {demoUploadUsed
                      ? 'You have already tested 1 PBIX file from this IP address. Downloads and additional uploads are locked.'
                      : 'You can upload and analyze 1 PBIX file from this IP address. Downloads and exports are locked in Demo mode.'}
                  </p>
                </div>
                {demoUploadUsed && (
                  <button
                    type="button"
                    onClick={() => openContactDemo('You have already used your 1 free PBIX upload for this IP address in the Demo version. Contact our sales team for full access.')}
                    className="shrink-0 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 cursor-pointer"
                  >
                    Contact for Demo
                  </button>
                )}
              </div>
            )}

            <div
              onDragEnter={handleDrag}
              onDragOver={handleDrag}
              onDragLeave={handleDrag}
              onDrop={handleDrop}
              onClick={openPicker}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPicker(); } }}
              className={`glow-border ${dragActive || selected ? 'is-active' : ''} rounded-3xl bg-gradient-to-br from-indigo-50/80 via-white/90 to-violet-50/85 backdrop-blur-xl p-3 shadow-xl shadow-indigo-950/[0.05] ring-1 ring-indigo-200/70 transition-all duration-300 hover:-translate-y-0.5 hover:ring-indigo-400/70 hover:shadow-[0_0_36px_rgba(99,102,241,0.28)] cursor-pointer ${uploading ? 'pointer-events-none opacity-70' : ''}`}
            >
              <input ref={fileInputRef} type="file" className="hidden" accept=".pbix" onChange={handleChange} />
              <div
                className={`relative overflow-hidden flex min-h-[270px] flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-all ${
                  dragActive
                    ? 'border-indigo-500 bg-indigo-100/70 scale-[0.995]'
                    : selected
                      ? 'border-emerald-400 bg-emerald-50/60'
                      : 'border-indigo-300/80 bg-gradient-to-br from-emerald-50/30 via-white to-teal-50/35 hover:border-emerald-300 hover:from-emerald-50/45 hover:via-white hover:to-teal-50/45'
                }`}
              >
                {/* Decorative corner waves */}
                {!selected && (
                  <>
                    <svg className="pointer-events-none absolute -left-4 -top-4 h-36 w-56 opacity-60" viewBox="0 0 240 140" fill="none" aria-hidden="true">
                      <path d="M0,0 L240,0 C175,35 125,15 70,65 C35,98 15,120 0,140 Z" fill="url(#dropWaveTop)" />
                      <defs>
                        <linearGradient id="dropWaveTop" x1="0" y1="0" x2="1" y2="1">
                          <stop offset="0%" stopColor="#c7d2fe" stopOpacity="0.55" />
                          <stop offset="100%" stopColor="#ddd6fe" stopOpacity="0.1" />
                        </linearGradient>
                      </defs>
                    </svg>
                    <svg className="pointer-events-none absolute -bottom-2 -right-2 h-32 w-64 opacity-70" viewBox="0 0 280 120" fill="none" aria-hidden="true">
                      <path d="M280,120 L0,120 C75,92 140,105 205,62 C240,38 262,18 280,0 Z" fill="url(#dropWaveBot)" />
                      <defs>
                        <linearGradient id="dropWaveBot" x1="0" y1="1" x2="1" y2="0">
                          <stop offset="0%" stopColor="#e0e7ff" stopOpacity="0.15" />
                          <stop offset="100%" stopColor="#c4b5fd" stopOpacity="0.55" />
                        </linearGradient>
                      </defs>
                    </svg>
                  </>
                )}

                {selected ? (
                  <div className="relative z-10 flex flex-col items-center gap-2">
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-600 shadow-sm ring-1 ring-emerald-200">
                      <CheckCircle2 className="h-7 w-7" />
                    </div>
                    <div className="mt-1 flex max-w-full items-center gap-2">
                      <File className="h-4 w-4 flex-shrink-0 text-emerald-600" />
                      <span className="truncate text-base font-bold text-slate-900" title={localFile?.path || selected.name}>{selected.name}</span>
                      <span className="flex-shrink-0 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                        {selected.size != null ? `${(selected.size / (1024 * 1024)).toFixed(2)} MB` : 'Local file'}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-emerald-700">
                      {localFile
                        ? 'Selected from this PC. It is analyzed in place. Click to replace.'
                        : 'File ready for QA testing. Click to replace.'}
                    </p>
                  </div>
                ) : (
                  <div className="relative z-10 flex flex-col items-center">
                    {/* 3D-style .PBIX + Cloud Upload Badge */}
                    <div className="relative mb-3 flex h-24 w-32 items-center justify-center" aria-hidden="true">
                      <div className="absolute inset-x-3 bottom-1 h-4 rounded-[50%] bg-gradient-to-r from-indigo-300/60 via-violet-400/60 to-indigo-300/60 blur-[1px]" />
                      <div className="absolute inset-x-4 bottom-2 h-2.5 rounded-[50%] bg-indigo-100/90 ring-1 ring-indigo-200" />
                      {/* Sparkle lines */}
                      <div className="absolute right-2 top-1 flex flex-col gap-1 rotate-12 opacity-70">
                        <span className="h-0.5 w-3 rounded-full bg-indigo-500 -rotate-12" />
                        <span className="h-0.5 w-4 rounded-full bg-violet-500 translate-x-1" />
                        <span className="h-0.5 w-2.5 rounded-full bg-indigo-400 rotate-12" />
                      </div>
                      {/* Document card */}
                      <div className="relative -mt-2 h-20 w-16 rounded-xl border border-indigo-100 bg-gradient-to-b from-white to-indigo-50 shadow-lg shadow-indigo-500/15">
                        <div className="absolute right-0 top-0 h-4 w-4 rounded-bl-lg rounded-tr-xl bg-gradient-to-br from-indigo-300 to-violet-400" />
                        <div className="mt-5 flex items-end justify-center gap-1">
                          <span className="h-3 w-2 rounded-xs bg-amber-300" />
                          <span className="h-5 w-2 rounded-xs bg-amber-400" />
                          <span className="h-7 w-2 rounded-xs bg-orange-500" />
                        </div>
                        <span className="absolute -left-4 bottom-2.5 rounded-lg bg-gradient-to-r from-amber-400 to-yellow-400 px-2 py-0.5 text-[10px] font-black tracking-tight text-slate-900 shadow-md ring-1 ring-amber-300">
                          .PBIX
                        </span>
                        <span className="absolute -bottom-2 -right-3 flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/40 ring-2 ring-white">
                          <UploadCloud className="h-4 w-4" />
                        </span>
                      </div>
                    </div>

                    <p className="mt-1 text-xl sm:text-2xl font-black tracking-tight text-slate-900">
                      Upload{' '}
                      <span className="bg-gradient-to-r from-indigo-600 to-violet-600 bg-clip-text text-transparent underline decoration-indigo-400/70 decoration-2 underline-offset-4">
                        PowerBI
                      </span>{' '}
                      File (.pbix)
                    </p>
                    <p className="mt-1.5 text-sm text-slate-500">Drag and drop your .pbix file here, or click to browse</p>
                    <button
                      type="button"
                      data-tour="select-pbix"
                      onClick={(e) => { e.stopPropagation(); openPicker(); }}
                      className="mt-5 inline-flex items-center gap-2.5 rounded-full bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 px-8 py-3 text-sm font-bold text-white shadow-[0_10px_25px_-5px_rgba(124,58,237,0.45)] transition-all hover:scale-[1.03] hover:shadow-[0_14px_30px_-5px_rgba(124,58,237,0.6)] active:scale-[0.98] cursor-pointer"
                    >
                      <FolderOpen className="h-4 w-4" />
                      Select .pbix File
                    </button>
                    <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs font-medium text-slate-500">
                      <span className="inline-flex items-center gap-1.5">
                        <File className="h-3.5 w-3.5 text-indigo-500" />
                        Supported format: <strong className="text-indigo-700">.pbix</strong>
                      </span>
                      <span className="text-slate-300">|</span>
                      <span className="inline-flex items-center gap-1.5">
                        <Layers className="h-3.5 w-3.5 text-indigo-500" />
                        Maximum size: <strong className="text-indigo-700">{maxUploadMb} MB</strong>
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {!isDesktop && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="glow-border is-active rounded-2xl p-[1.5px] shadow-[0_10px_30px_-8px_rgba(99,102,241,0.25)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_0_34px_rgba(124,58,237,0.42)]"
              >
                <div className="relative overflow-hidden rounded-[15px] bg-gradient-to-r from-indigo-50/85 via-purple-50/75 to-violet-100/85 px-5 py-4 text-slate-900">
                  {/* Soft flowing pastel waves */}
                  <svg
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-16 w-full opacity-75"
                    viewBox="0 0 800 90"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <defs>
                      <linearGradient id="wlLightWaveFill" x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="#e0e7ff" stopOpacity="0.1" />
                        <stop offset="55%" stopColor="#c4b5fd" stopOpacity="0.45" />
                        <stop offset="100%" stopColor="#a78bfa" stopOpacity="0.6" />
                      </linearGradient>
                      <linearGradient id="wlLightWaveStroke" x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="#818cf8" stopOpacity="0.15" />
                        <stop offset="50%" stopColor="#8b5cf6" stopOpacity="0.7" />
                        <stop offset="100%" stopColor="#c084fc" stopOpacity="0.45" />
                      </linearGradient>
                    </defs>
                    <path d="M0,78 C170,42 330,88 530,54 C660,32 740,56 800,34 L800,90 L0,90 Z" fill="url(#wlLightWaveFill)" />
                    <path d="M0,70 C190,38 350,84 540,50 C670,28 745,52 800,26" fill="none" stroke="url(#wlLightWaveStroke)" strokeWidth="1.6" />
                  </svg>

                  <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      {/* Mini Laptop + .PBIX Card Illustration */}
                      <div className="relative hidden sm:flex h-16 w-20 flex-shrink-0 items-center justify-center pr-3 border-r border-indigo-200/70" aria-hidden="true">
                        <div className="absolute inset-x-1 bottom-0.5 h-3 rounded-full bg-indigo-300/40 blur-md" />
                        <div className="relative h-11 w-14 rounded-lg border border-indigo-200 bg-gradient-to-b from-slate-800 to-indigo-950 shadow-md">
                          <div className="absolute -top-2.5 right-0.5 h-9 w-8 rounded-md border border-indigo-100 bg-gradient-to-b from-white to-indigo-50 shadow-md p-1.5">
                            <div className="flex items-end gap-0.5 h-4 justify-center mt-1">
                              <span className="w-1 h-2 rounded-xs bg-amber-400" />
                              <span className="w-1 h-3 rounded-xs bg-amber-500" />
                              <span className="w-1 h-4 rounded-xs bg-orange-500" />
                            </div>
                          </div>
                          <span className="absolute -left-2 bottom-1.5 rounded-md bg-gradient-to-r from-indigo-600 to-violet-600 px-1.5 py-0.5 text-[8px] font-black tracking-tight text-white shadow">
                            .PBIX
                          </span>
                        </div>
                        <div className="absolute bottom-1.5 h-1.5 w-16 rounded-b-md bg-gradient-to-r from-slate-300 via-indigo-200 to-slate-300 shadow-xs" />
                      </div>

                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Monitor className="h-4 w-4 text-indigo-600 sm:hidden" />
                          <span className="text-sm font-extrabold tracking-tight text-slate-900">
                            Web Lite{' '}
                            <span className="text-violet-700">(Max {maxUploadMb} MB)</span>
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                            ⚡ Heavy App Available
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed text-slate-600 max-w-md">
                          Working with large PBIX files (25 MB – 200+ MB)? Run full local QA on your PC for faster and more reliable analysis.
                        </p>
                      </div>
                    </div>

                    <DesktopDownloadButton className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-[0_8px_20px_-4px_rgba(124,58,237,0.5)] transition-all hover:shadow-[0_12px_26px_-4px_rgba(124,58,237,0.7)] hover:scale-[1.02] active:scale-[0.98] cursor-pointer">
                      Download Desktop (.exe)
                    </DesktopDownloadButton>
                  </div>
                </div>
              </div>
            )}

            {/* Expected font (used by the Font Consistency check) */}
            <div className="rounded-2xl bg-gradient-to-br from-indigo-50/70 via-white/90 to-purple-50/70 backdrop-blur-xl p-4 sm:p-5 space-y-3 border border-indigo-200/75 shadow-md shadow-indigo-950/[0.03] transition-all duration-300 hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-[0_0_30px_rgba(99,102,241,0.22)]">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="expected-font" className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-800">
                  <Type className="h-4 w-4 text-indigo-600" />
                  Expected Report Font
                </label>
                <span className="text-[11px] font-medium text-slate-500">Checked on visual headers and values</span>
              </div>
              <input
                id="expected-font"
                type="text"
                value={expectedFont}
                onChange={(e) => setExpectedFont(e.target.value)}
                placeholder="e.g. Segoe UI, Calibri, Arial, DIN..."
                className="w-full rounded-xl border border-indigo-200/70 bg-white/80 px-3.5 py-2.5 text-sm font-medium text-slate-800 transition-all focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/10"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[11px] font-semibold text-slate-500">Presets:</span>
                {fontPresets.map((font) => (
                  <button
                    key={font}
                    type="button"
                    onClick={() => setExpectedFont(font)}
                    className={`rounded-full px-3 py-1 text-xs transition-all cursor-pointer ${
                      expectedFont.toLowerCase() === font.toLowerCase()
                        ? 'bg-gradient-to-r from-indigo-600 to-violet-600 font-bold text-white shadow-sm'
                        : 'border border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:bg-indigo-50/50 hover:text-indigo-700'
                    }`}
                  >
                    {font}
                  </button>
                ))}
              </div>
            </div>

            {uploading && (
              <div className="space-y-3 rounded-xl border border-indigo-100 bg-indigo-50/70 p-4">
                <div className="flex items-center justify-between text-xs font-semibold text-indigo-900">
                  <span className="flex items-center gap-2">
                    {uploadProgress >= 100 ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                    )}
                    <span>
                      {localFile
                        ? 'Starting local analysis...'
                        : uploadProgress >= 100
                        ? 'File received. Queuing QA job...'
                        : 'Uploading PBIX file...'}
                    </span>
                  </span>
                  <span className="flex items-center gap-1 rounded-full border border-indigo-200 bg-white px-2.5 py-1 font-mono text-xs text-indigo-700">
                    <Clock className="h-3.5 w-3.5 text-indigo-500" />
                    {uploadProgress >= 100
                      ? 'Upload Complete'
                      : uploadEtaSeconds !== null
                        ? `Upload ETA: ${formatTimer(uploadEtaSeconds)}`
                        : 'Measuring speed...'}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-indigo-100">
                  <div
                    className={`h-full transition-all duration-300 ${uploadProgress >= 100 ? 'bg-emerald-500' : 'bg-indigo-600'}`}
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            {tooLarge && (
              <div className="flex flex-col gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 sm:flex-row sm:items-center" role="alert">
                <div className="flex-1">
                  <p className="text-sm font-bold text-amber-950">This PBIX file is larger than the Web Lite limit ({maxUploadMb} MB)</p>
                  <p className="mt-1 text-xs leading-relaxed text-amber-900">
                    Download the Windows Desktop Heavy Edition to process large files locally with full PC performance.
                  </p>
                </div>
                <DesktopDownloadButton className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-indigo-600 px-5 py-3 text-sm font-bold text-white shadow-md hover:bg-indigo-700">Download Desktop App</DesktopDownloadButton>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-700" role="alert">
                <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-600" />
                <div className="space-y-0.5">
                  <span className="block font-bold">Upload failed:</span>
                  <p>{error}</p>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <button
                onClick={handleCancelUpload}
                disabled={!uploading && !selected}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 shadow-xs transition-all hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                {uploading ? 'Cancel Upload' : 'Clear Selection'}
              </button>
              <button
                data-tour="run-qa-suite"
                onClick={handleUpload}
                disabled={!selected || uploading}
                className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 via-indigo-600 to-violet-600 px-7 py-2.5 text-sm font-bold text-white shadow-lg shadow-indigo-500/25 transition-all hover:shadow-indigo-500/40 hover:-translate-y-0.5 disabled:opacity-50 disabled:hover:translate-y-0 cursor-pointer"
              >
                {uploading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{uploadProgress >= 100 ? 'Starting QA Job...' : `Uploading (${uploadProgress}%)...`}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    <span>Run QA Test Suite</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* What We Validate */}
          <aside className="rounded-3xl bg-gradient-to-b from-indigo-50/75 via-white/90 to-purple-50/75 backdrop-blur-xl p-5 border border-indigo-200/75 shadow-xl shadow-indigo-950/[0.04] transition-all duration-300 hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-[0_0_34px_rgba(99,102,241,0.24)]">
            <h2 className="flex items-center gap-2 text-base font-black text-slate-900 pb-3 border-b border-indigo-100/80">
              <ListChecks className="h-5 w-5 text-indigo-600" />
              What We Validate
            </h2>
            <ul className="mt-2 space-y-1">
              {VALIDATIONS.map(({ title, desc, icon: Icon, tone }) => (
                <li key={title} className="flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-indigo-50/70">
                  <span className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl ring-1 ring-inset ring-black/5 ${tone}`}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-bold text-slate-900">{title}</span>
                    <span className="block text-[11px] text-slate-500 leading-snug">{desc}</span>
                  </span>
                </li>
              ))}
            </ul>
          </aside>
        </div>
      </div>
      <DemoGuidedTour page="upload" />
    </div>
  );
}

const VALIDATIONS = [
  { title: 'DAX Analysis', desc: 'Measure quality, complexity and best practices', icon: Sigma, tone: 'bg-indigo-50 text-indigo-600' },
  { title: 'Power Query (M)', desc: 'Query steps, naming and performance checks', icon: Database, tone: 'bg-sky-50 text-sky-600' },
  { title: 'Font Consistency', desc: 'Fonts, sizes and styling standards', icon: Type, tone: 'bg-rose-50 text-rose-600' },
  { title: 'Visual Alignment', desc: 'Layout, spacing and visual consistency', icon: LayoutGrid, tone: 'bg-emerald-50 text-emerald-600' },
  { title: 'Mobile Layout', desc: 'Mobile view configuration and usability', icon: Smartphone, tone: 'bg-blue-50 text-blue-600' },
  { title: 'SE / FE Profiler', desc: 'Performance and query execution insights', icon: Activity, tone: 'bg-pink-50 text-pink-600' },
  { title: 'Export Validation', desc: 'PDF / Excel export checks and reliability', icon: FileSpreadsheet, tone: 'bg-amber-50 text-amber-600' },
];

const STEPS = [
  { title: 'Upload PBIX', desc: 'Add your report file', icon: UploadCloud },
  { title: 'Auto Analyze', desc: 'Validate across 15+ QA checks', icon: Search },
  { title: 'Get Detailed Report', desc: 'Sheet-wise, visual-wise results with insights', icon: BarChart3 },
];

function PbixIllustration() {
  return (
    <div className="relative h-80 w-64">
      <div className="absolute inset-x-4 bottom-2 h-16 rounded-[50%] bg-gradient-to-r from-sky-300/50 via-indigo-300/60 to-violet-300/50 blur-md" />
      <div className="absolute inset-x-8 bottom-6 h-10 rounded-[50%] border-4 border-white/80 bg-indigo-100/70" />
      <div className="absolute left-2 top-6 h-24 w-20 rounded-xl border border-white/70 bg-white/60 shadow-md backdrop-blur" >
        <div className="absolute bottom-3 left-3 flex items-end gap-1">
          <span className="h-4 w-2 rounded-sm bg-indigo-300" />
          <span className="h-6 w-2 rounded-sm bg-indigo-400" />
          <span className="h-9 w-2 rounded-sm bg-violet-400" />
        </div>
      </div>
      <div className="absolute right-0 top-16 h-20 w-20 rounded-xl border border-white/70 bg-white/60 shadow-md backdrop-blur">
        <div className="absolute inset-4 rounded-full border-[6px] border-indigo-200 border-t-violet-400" />
      </div>
      <div className="absolute left-12 top-14 h-56 w-44 rounded-2xl border border-white bg-gradient-to-b from-white to-indigo-50 shadow-2xl shadow-indigo-300/50">
        <div className="absolute right-0 top-0 h-10 w-10 rounded-bl-2xl rounded-tr-2xl bg-gradient-to-br from-indigo-300 to-violet-400" />
        <div className="absolute left-12 top-12 flex items-end gap-1.5">
          <span className="h-8 w-4 rounded-sm bg-amber-300" />
          <span className="h-12 w-4 rounded-sm bg-amber-400" />
          <span className="h-16 w-4 rounded-sm bg-orange-400" />
        </div>
        <div className="absolute -left-4 top-32 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xl font-extrabold text-white shadow-lg -rotate-6">
          .PBIX
        </div>
        <div className="absolute -bottom-4 -right-4 flex h-16 w-14 items-center justify-center rounded-b-[40%] rounded-t-lg bg-gradient-to-b from-indigo-500 to-blue-700 text-white shadow-lg">
          <ShieldCheck className="h-8 w-8" />
        </div>
      </div>
    </div>
  );
}
