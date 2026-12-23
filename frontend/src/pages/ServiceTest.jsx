import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import axios from 'axios';
import { Cloud, User, CheckSquare, Square, AlertCircle, Loader2, Settings, LogOut, ExternalLink, ShieldCheck, ArrowLeft, Clock } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { getDesktopApi } from '../lib/desktop.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default function ServiceTest() {
  const [reportUrl, setReportUrl] = useState('');
  
  // User auth state
  const [username, setUsername] = useState(null);
  const [token, setToken] = useState(null);
  
  // Custom Azure App credentials
  // No built-in tenant/app IDs: each organization enters its own Azure app registration
  // (saved per machine in localStorage). Empty values fall back to the server's CLIENT_ID/TENANT_ID.
  const [customClientId, setCustomClientId] = useState(localStorage.getItem('pbi_custom_client_id') || '');
  const [customTenantId, setCustomTenantId] = useState(localStorage.getItem('pbi_custom_tenant_id') || '');
  // Desktop app: sign in through the system browser (Conditional Access / Authenticator MFA)
  const [desktopApi, setDesktopApi] = useState(null);
  const [useSystemBrowser, setUseSystemBrowser] = useState(localStorage.getItem('pbi_use_system_browser') !== 'false');
  const loopbackCancelRef = React.useRef(false);
  // NOTE: redirect URI MUST be plain origin (no # hash, no trailing slash) - the hash fragment is never sent to Azure
  // Azure always strips the fragment. We forward internally via App.jsx after the redirect lands.
  const CLEAN_REDIRECT_URI = window.location.origin; // e.g. http://localhost:5173
  const [customRedirectUri, setCustomRedirectUri] = useState(CLEAN_REDIRECT_URI);
  
  const [checks, setChecks] = useState({
    naming: true,
    functional: true,
    export_pdf: true,
    export_excel: true
  });
  
  const [expectedFont, setExpectedFont] = useState('Segoe UI');
  const [connecting, setConnecting] = useState(false);
  const [running, setRunning] = useState(false);
  const ESTIMATED_SECONDS = 30;
  const [countdownSeconds, setCountdownSeconds] = useState(ESTIMATED_SECONDS);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  const navigate = useNavigate();
  const location = useLocation();
  const timerRef = React.useRef(null);
  const { session: appSession, loading: authLoading } = useAuth();

  useEffect(() => {
    let active = true;
    getDesktopApi().then((api) => { if (active) setDesktopApi(api); });
    return () => { active = false; loopbackCancelRef.current = true; };
  }, []);

  const LOOPBACK_REDIRECT_URI = `${window.location.origin}/api/service/oauth/loopback`;

  const exchangeCode = async (code, state, redirectUri) => {
    const response = await axios.post('/api/service/oauth/callback', {
      code,
      state,
      redirect_uri: redirectUri,
      client_id: customClientId || localStorage.getItem('pbi_custom_client_id') || undefined,
      tenant_id: customTenantId || localStorage.getItem('pbi_custom_tenant_id') || undefined
    });
    if (response.data.success) {
      setToken(response.data.token);
      setUsername(response.data.username);
      setSuccessMsg(`Authenticated successfully as: ${response.data.username}`);
    }
  };

  // Desktop: open Microsoft sign-in in the system browser and collect the code from the
  // local loopback endpoint (the app window keeps the Supabase session).
  const signInWithSystemBrowser = async () => {
    const response = await axios.post('/api/service/connect', {
      auth_mode: 'delegated',
      redirect_uri: LOOPBACK_REDIRECT_URI,
      client_id: customClientId || undefined,
      tenant_id: customTenantId || undefined
    });
    const { auth_url: authUrl, state } = response.data;
    if (!authUrl || !state) throw new Error('Sign-in URL was not returned by the server.');
    const opened = await desktopApi.open_external_url(authUrl);
    if (!opened) throw new Error('Could not open the system browser.');
    setSuccessMsg('Complete the Microsoft sign-in in your browser, then return here.');

    loopbackCancelRef.current = false;
    const deadline = Date.now() + 5 * 60 * 1000;
    while (Date.now() < deadline && !loopbackCancelRef.current) {
      await sleep(2000);
      const res = await axios.get(`/api/service/oauth/pending/${encodeURIComponent(state)}`, {
        validateStatus: (st) => st === 200 || st === 202 || st === 400
      });
      if (res.status === 202) continue;
      if (res.status === 400) throw new Error(res.data.error || 'Microsoft sign-in failed.');
      await exchangeCode(res.data.code, state, LOOPBACK_REDIRECT_URI);
      return;
    }
    throw new Error('Timed out waiting for the browser sign-in (5 minutes).');
  };

  useEffect(() => {
    if (running) {
      setCountdownSeconds(ESTIMATED_SECONDS);
      timerRef.current = setInterval(() => {
        setCountdownSeconds((prev) => (prev > 0 ? prev - 1 : 0));
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [running]);

  const formatTimer = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}s`;
  };

  // Handle OAuth Redirect callback on mount
  useEffect(() => {
    const handleCallback = async () => {
      // Wait until the application session is restored after the full-page
      // Microsoft redirect. The callback endpoint itself requires this token.
      if (authLoading || !appSession?.access_token) return;

      // Check query parameters in window.location.search or hash
      const searchString = window.location.search || (window.location.href.includes('?') ? '?' + window.location.href.split('?')[1] : '');
      if (searchString) {
        const searchParams = new URLSearchParams(searchString.startsWith('?') ? searchString.slice(1) : searchString);
        const code = searchParams.get('code');
        const state = searchParams.get('state');
        const errDesc = searchParams.get('error_description') || searchParams.get('error');

        // Immediately clean search params from address bar
        window.history.replaceState({}, document.title, window.location.pathname);

        if (errDesc) {
          setError(decodeURIComponent(errDesc.replace(/\+/g, ' ')));
          return;
        }

        if (code) {
          setConnecting(true);
          setError(null);
          try {
            // CRITICAL: must use the exact same redirect_uri as was used in the auth request
            // The hash (#) is never sent to Azure, so we always use plain origin
            await exchangeCode(code, state, window.location.origin);
          } catch (err) {
            console.error(err);
            setError(err.response?.data?.error || "Microsoft login exchange failed. Check your Azure settings.");
          } finally {
            setConnecting(false);
          }
        }
      }
    };
    
    handleCallback();
  }, [location, customRedirectUri, authLoading, appSession?.access_token]);

  const handleMicrosoftSignIn = async () => {
    setConnecting(true);
    setError(null);
    setSuccessMsg(null);
    
    if (customClientId) localStorage.setItem('pbi_custom_client_id', customClientId);
    if (customTenantId) localStorage.setItem('pbi_custom_tenant_id', customTenantId);

    if (desktopApi?.open_external_url && useSystemBrowser) {
      try {
        await signInWithSystemBrowser();
      } catch (err) {
        console.error(err);
        setSuccessMsg(null);
        setError(err.response?.data?.error || err.message || 'Microsoft sign-in failed.');
      } finally {
        setConnecting(false);
      }
      return;
    }

    try {
      // Always use plain origin as redirect_uri — hash fragments are never sent to Azure
      const redirectUri = window.location.origin;
      const response = await axios.post('/api/service/connect', {
        auth_mode: 'delegated',
        redirect_uri: redirectUri,
        client_id: customClientId || undefined,
        tenant_id: customTenantId || undefined
      });
      
      if (response.data.auth_url) {
        // Save custom settings before redirect
        if (customClientId) localStorage.setItem('pbi_custom_client_id', customClientId);
        if (customTenantId) localStorage.setItem('pbi_custom_tenant_id', customTenantId);
        if (customRedirectUri) localStorage.setItem('pbi_custom_redirect_uri', customRedirectUri);
        // Redirect user to Microsoft Azure AD login page
        window.location.href = response.data.auth_url;
      }
    } catch (err) {
      console.error(err);
      setError(err.response?.data?.error || "Failed to initiate Microsoft sign-in. Check your Azure Client ID.");
    } finally {
      setConnecting(false);
    }
  };

  const handleSignOut = () => {
    setToken(null);
    setUsername(null);
    setSuccessMsg(null);
    setError(null);
    // Clear URL parameters completely
    window.history.replaceState({}, document.title, window.location.pathname + window.location.hash.split('?')[0]);
  };

  const handleToggleCheck = (key) => {
    setChecks(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  const handleRunTests = async () => {
    if (!reportUrl.trim()) {
      setError("Please specify a live Power BI report URL from app.powerbi.com.");
      return;
    }
    
    if (!token) {
      setError("Please sign in with your Microsoft account first.");
      return;
    }

    setRunning(true);
    setError(null);
    
    const activeChecks = Object.keys(checks).filter(k => checks[k]);
    if (activeChecks.length === 0) {
      setError("Please select at least one QA check type to execute.");
      setRunning(false);
      return;
    }
    
    try {
      const response = await axios.post('/api/service/test', {
        report_url: reportUrl.trim(),
        checks: activeChecks,
        auth_mode: 'delegated',
        token: token,
        expected_font: expectedFont.trim() || undefined
      });
      
      const jobId = response.data.job_id;
      navigate(`/jobs/${jobId}/status`);
      
    } catch (err) {
      console.error(err);
      setError(err.response?.data?.error || "Failed to trigger BI Service testing.");
      setRunning(false);
    }
  };

  const fontPresets = ['Segoe UI', 'Calibri', 'Arial', 'DIN', 'Segoe UI Semibold', 'Georgia'];

  return (
    <div className="max-w-4xl mx-auto py-8 px-4 sm:px-6 space-y-6">
      {/* Back button */}
      <button 
        onClick={() => navigate('/landing')}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-indigo-600 transition-colors"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Process Selection
      </button>

      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">BI Service Testing</h1>
        <p className="text-slate-600 text-sm mt-1">
          Authenticate with Microsoft to read and audit live BI Service reports, datasets, and visuals.
        </p>
      </div>

      <div className="space-y-6">
        {/* Step 1: Microsoft Authentication Panel */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-indigo-600" />
              1. Microsoft Authentication
            </label>
            {username && (
              <span className="text-[11px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded">
                Connected
              </span>
            )}
          </div>

          {username ? (
            /* Active Authenticated State */
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-emerald-900 text-xs">
                <div className="p-2 bg-emerald-100 rounded-lg">
                  <User className="h-4 w-4 text-emerald-700" />
                </div>
                <div>
                  <span className="block text-[10px] text-emerald-600 font-bold uppercase tracking-wider">Signed in as</span>
                  <span className="font-bold text-slate-900 text-sm">{username}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="px-3 py-1.5 bg-white border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs font-bold rounded-lg shadow-sm flex items-center gap-1.5 transition-colors self-start sm:self-auto"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          ) : (
            /* Unauthenticated State */
            <div className="space-y-4">
              {/* Azure App Credentials Inputs */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Settings className="h-3.5 w-3.5 text-indigo-600" />
                    Azure App Registration Credentials
                  </span>
                  <span className="text-[10px] text-slate-500 font-medium">From Azure Portal Overview</span>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Application (Client) ID <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="Application (client) ID from your Azure app registration"
                      value={customClientId}
                      onChange={(e) => {
                        setCustomClientId(e.target.value);
                        localStorage.setItem('pbi_custom_client_id', e.target.value);
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-xs focus:outline-none focus:border-indigo-500 bg-white"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Directory (Tenant) ID <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="Directory (tenant) ID, or organizations"
                      value={customTenantId}
                      onChange={(e) => {
                        setCustomTenantId(e.target.value);
                        localStorage.setItem('pbi_custom_tenant_id', e.target.value);
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-xs focus:outline-none focus:border-indigo-500 bg-white"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Azure Redirect URI (SPA Web Platform)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={desktopApi && useSystemBrowser ? LOOPBACK_REDIRECT_URI : CLEAN_REDIRECT_URI}
                        className="w-full px-3 py-2 border border-slate-200 bg-slate-100 rounded-lg font-mono text-xs text-slate-600 cursor-default"
                      />
                      <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 border border-emerald-200 px-2 py-1.5 rounded-lg whitespace-nowrap">
                        Auto-detected
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {desktopApi && (
                <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={useSystemBrowser}
                    onChange={(e) => {
                      setUseSystemBrowser(e.target.checked);
                      localStorage.setItem('pbi_use_system_browser', String(e.target.checked));
                    }}
                  />
                  <span>
                    Sign in through my default browser (needed when Conditional Access or Microsoft Authenticator MFA
                    blocks sign-in inside the app). Register the redirect URI shown above in Azure.
                  </span>
                </label>
              )}

              <button
                type="button"
                onClick={handleMicrosoftSignIn}
                disabled={connecting}
                className="w-full py-3 bg-[#2F2F2F] hover:bg-black text-white text-xs font-bold rounded-xl shadow flex items-center justify-center gap-2.5 transition-colors disabled:opacity-50"
              >
                {connecting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Connecting with Microsoft Identity...
                  </>
                ) : (
                  <>
                    <svg className="h-4 w-4" viewBox="0 0 23 23">
                      <path fill="#f35325" d="M1 1h10v10H1z"/>
                      <path fill="#81bc06" d="M12 1h10v10H12z"/>
                      <path fill="#05a6f0" d="M1 12h10v10H1z"/>
                      <path fill="#ffba08" d="M12 12h10v10H12z"/>
                    </svg>
                    Sign in with Work or School Account (Azure AD)
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {/* Step 2: Power BI Report URL */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-3">
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
            2. Power BI Report URL (app.powerbi.com)
          </label>
          <input
            type="text"
            placeholder="e.g., https://app.powerbi.com/groups/me/reports/e8b1b228-..."
            value={reportUrl}
            onChange={(e) => setReportUrl(e.target.value)}
            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-xs font-mono focus:outline-none focus:border-indigo-500"
          />
          <p className="text-[11px] text-slate-400">
            Open the report in your browser on BI Service, copy the URL from the address bar, and paste it here.
          </p>
        </div>

        {/* Step 2.5: Expected Font Family Check */}
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
              3. Expected Font Consistency Validation
            </label>
            <span className="text-[11px] text-slate-500 font-medium">Headers & Values</span>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            Enter expected brand/theme font to validate visual titles and data labels across the published report.
          </p>

          <input
            type="text"
            value={expectedFont}
            onChange={(e) => setExpectedFont(e.target.value)}
            placeholder="e.g. Segoe UI, Calibri, Arial..."
            className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-800 shadow-sm"
          />

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] text-slate-500 font-medium mr-1">Presets:</span>
            {fontPresets.map((font) => (
              <button
                key={font}
                type="button"
                onClick={() => setExpectedFont(font)}
                className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                  expectedFont.toLowerCase() === font.toLowerCase()
                    ? 'bg-indigo-600 text-white font-semibold shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {font}
              </button>
            ))}
          </div>
        </div>

        {/* Step 4: QA Audits Selection */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
            4. Select QA Audits to Execute
          </label>
          <div className="space-y-3">
            <div 
              onClick={() => handleToggleCheck('naming')}
              className="flex items-start gap-3 cursor-pointer p-2 hover:bg-slate-50 rounded-lg select-none"
            >
              {checks.naming ? <CheckSquare className="h-5 w-5 text-indigo-600 mt-0.5 flex-shrink-0" /> : <Square className="h-5 w-5 text-slate-400 mt-0.5 flex-shrink-0" />}
              <div>
                <h3 className="text-sm font-bold text-slate-800">Database & Name Compliance Checks</h3>
                <p className="text-xs text-slate-500">Reads dataset schema, tables, M queries, and calculated columns directly from BI Service.</p>
              </div>
            </div>

            <div 
              onClick={() => handleToggleCheck('functional')}
              className="flex items-start gap-3 cursor-pointer p-2 hover:bg-slate-50 rounded-lg select-none"
            >
              {checks.functional ? <CheckSquare className="h-5 w-5 text-indigo-600 mt-0.5 flex-shrink-0" /> : <Square className="h-5 w-5 text-slate-400 mt-0.5 flex-shrink-0" />}
              <div>
                <h3 className="text-sm font-bold text-slate-800">Playwright Visual & Bookmark Integrity</h3>
                <p className="text-xs text-slate-500">Automates browser traversal of pages, bookmarks, and slicers to test visual stability.</p>
              </div>
            </div>

            <div 
              onClick={() => handleToggleCheck('export_pdf')}
              className="flex items-start gap-3 cursor-pointer p-2 hover:bg-slate-50 rounded-lg select-none"
            >
              {checks.export_pdf ? <CheckSquare className="h-5 w-5 text-indigo-600 mt-0.5 flex-shrink-0" /> : <Square className="h-5 w-5 text-slate-400 mt-0.5 flex-shrink-0" />}
              <div>
                <h3 className="text-sm font-bold text-slate-800">PDF Report Export Verification</h3>
                <p className="text-xs text-slate-500">Calls cloud ExportTo API, polls status, downloads and validates document structure.</p>
              </div>
            </div>

            <div 
              onClick={() => handleToggleCheck('export_excel')}
              className="flex items-start gap-3 cursor-pointer p-2 hover:bg-slate-50 rounded-lg select-none"
            >
              {checks.export_excel ? <CheckSquare className="h-5 w-5 text-indigo-600 mt-0.5 flex-shrink-0" /> : <Square className="h-5 w-5 text-slate-400 mt-0.5 flex-shrink-0" />}
              <div>                <h3 className="text-sm font-bold text-slate-800">Excel Visual Data Export Check</h3>
                <p className="text-xs text-slate-500">Extracts data from report visuals and checks row counts and exported column names.</p>
              </div>
            </div>
          </div>
        </div>

        {/* Live Countdown Time during execution */}
        {running && (
          <div className="p-4 bg-indigo-50/70 border border-indigo-100 rounded-xl flex items-center justify-between text-xs font-semibold text-indigo-900">
            <span className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
              <span>Auditing BI Service Report...</span>
            </span>
            <span className="flex items-center gap-1 bg-white px-2.5 py-1 rounded-full border border-indigo-200 text-indigo-700 font-mono text-xs">
              <Clock className="h-3.5 w-3.5 text-indigo-500" />
              {countdownSeconds > 0 ? `Est. ${formatTimer(countdownSeconds)} left` : 'Finalizing...'}
            </span>
          </div>
        )}

        {/* Alerts and errors */}
        {error && (
          <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5 text-rose-600" />
            <span className="leading-relaxed">{error}</span>
          </div>
        )}
        
        {successMsg && (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs flex items-center gap-2">
            <Cloud className="h-4 w-4 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Submit */}
        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={() => navigate('/landing')}
            className="px-4 py-2 border border-slate-200 text-slate-700 text-xs font-semibold rounded-lg hover:bg-slate-100 transition-colors"
          >
            Back
          </button>
          <button
            type="button"
            onClick={handleRunTests}
            disabled={running || !token}
            className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-sm disabled:opacity-50 flex items-center gap-2 transition-colors cursor-pointer"
          >
            {running ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Auditing Report ({countdownSeconds > 0 ? formatTimer(countdownSeconds) : 'Finalizing'})...</span>
              </>
            ) : (
              'Run Live QA Tests'
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
