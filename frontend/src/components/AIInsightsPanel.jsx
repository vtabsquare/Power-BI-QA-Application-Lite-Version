import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Sparkles, Loader2, AlertTriangle, FileText, Image as ImageIcon, Cpu, Database } from 'lucide-react';

/**
 * Optional AI layer. Everything here is advisory: it never changes a stored check result.
 * The executive summary also works without AI (deterministic, rule-based).
 */
export default function AIInsightsPanel({ jobId, daxProfiles = [] }) {
  const [status, setStatus] = useState({ enabled: false, model: null, loaded: false });
  const [summary, setSummary] = useState(null);
  const [busy, setBusy] = useState({});
  const [errors, setErrors] = useState({});
  const [refactors, setRefactors] = useState({});
  const [mSuggestions, setMSuggestions] = useState(null);
  const [anomalies, setAnomalies] = useState(null);

  useEffect(() => {
    axios.get('/api/ai/status')
      .then((r) => setStatus({ ...r.data, loaded: true }))
      .catch(() => setStatus({ enabled: false, model: null, loaded: true }));
  }, []);

  const run = async (key, fn) => {
    setBusy((b) => ({ ...b, [key]: true }));
    setErrors((e) => ({ ...e, [key]: null }));
    try {
      await fn();
    } catch (err) {
      setErrors((e) => ({ ...e, [key]: err.response?.data?.error || err.message || 'Request failed' }));
    } finally {
      setBusy((b) => ({ ...b, [key]: false }));
    }
  };

  const loadSummary = () => run('summary', async () => {
    const r = await axios.post(`/api/ai/jobs/${jobId}/executive-summary`);
    setSummary(r.data);
  });

  const refactor = (name) => run(`dax:${name}`, async () => {
    const r = await axios.post(`/api/ai/jobs/${jobId}/dax-refactor`, { measure_name: name });
    setRefactors((x) => ({ ...x, [name]: r.data }));
  });

  const loadM = () => run('m', async () => {
    const r = await axios.post(`/api/ai/jobs/${jobId}/m-suggestions`, {});
    setMSuggestions(r.data.queries || {});
  });

  const scanScreenshots = () => run('vision', async () => {
    const r = await axios.post(`/api/ai/jobs/${jobId}/visual-anomalies`);
    setAnomalies(r.data);
  });

  const slowMeasures = daxProfiles.filter((p) => p.status === 'fail' || p.status === 'warning').slice(0, 15);
  const ErrorLine = ({ k }) => errors[k] ? (
    <p className="text-xs text-rose-700 flex items-center gap-1.5"><AlertTriangle className="h-3.5 w-3.5" />{errors[k]}</p>
  ) : null;

  return (
    <div className="space-y-6 w-full">
      <div className="bg-gradient-to-r from-slate-900 to-violet-900 rounded-2xl p-6 text-white shadow-md">
        <div className="flex items-center gap-2">
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-violet-500/20 text-violet-200 border border-violet-400/30">
            Optional AI layer
          </span>
          <span className="text-xs text-slate-300">
            {status.loaded ? (status.enabled ? `On (${status.model})` : 'Off: no GEMINI_API_KEY configured') : 'Checking...'}
          </span>
        </div>
        <h2 className="text-xl font-extrabold mt-1.5 flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-violet-300" /> AI Insights
        </h2>
        <p className="text-xs text-slate-300 max-w-2xl mt-1">
          Suggestions only. Pass/fail results above come from the deterministic rules and are never changed by AI.
        </p>
      </div>

      {/* Executive summary (works without AI) */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2"><FileText className="h-4 w-4 text-indigo-600" />Executive QA summary</h3>
          <button onClick={loadSummary} disabled={busy.summary}
            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg disabled:opacity-50 flex items-center gap-1.5 cursor-pointer">
            {busy.summary && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {summary ? 'Regenerate' : 'Generate'}
          </button>
        </div>
        <ErrorLine k="summary" />
        {summary && (
          <div className="space-y-2">
            <p className="text-[10px] uppercase font-bold tracking-wider text-slate-500">
              Source: {summary.source === 'ai' ? `AI (${summary.model})` : 'rule-based summary'}
              {summary.ai_error ? ` (AI unavailable: ${summary.ai_error})` : ''}
            </p>
            <p className="text-sm font-semibold text-slate-900">{summary.headline}</p>
            <pre className="text-xs text-slate-700 whitespace-pre-wrap font-sans bg-slate-50 border border-slate-200 rounded-xl p-3">{summary.markdown}</pre>
          </div>
        )}
      </section>

      {status.enabled && (
        <>
          <section className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2"><Cpu className="h-4 w-4 text-indigo-600" />DAX refactoring (schema-grounded)</h3>
            {slowMeasures.length === 0 && <p className="text-xs text-slate-500">No slow or moderate measures in this job's DAX profile.</p>}
            {slowMeasures.map((p) => {
              const k = `dax:${p.name}`;
              const r = refactors[p.name];
              return (
                <div key={p.name} className="border border-slate-200 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-slate-800 truncate">{p.name}</span>
                    <button onClick={() => refactor(p.name)} disabled={busy[k]}
                      className="px-2.5 py-1 border border-indigo-200 text-indigo-700 hover:bg-indigo-50 text-xs font-bold rounded-lg disabled:opacity-50 flex items-center gap-1 cursor-pointer">
                      {busy[k] && <Loader2 className="h-3 w-3 animate-spin" />} Suggest rewrite
                    </button>
                  </div>
                  <ErrorLine k={k} />
                  {r && (
                    <div className="space-y-1.5">
                      {r.uses_only_known_columns === false && (
                        <p className="text-xs text-amber-700 font-semibold">Check carefully: the suggestion references columns not seen in this model.</p>
                      )}
                      <pre className="text-xs bg-slate-900 text-emerald-300 rounded-lg p-3 whitespace-pre-wrap">{r.optimized_dax}</pre>
                      {r.explanation && <p className="text-xs text-slate-600">{r.explanation}</p>}
                    </div>
                  )}
                </div>
              );
            })}
          </section>

          <section className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2"><Database className="h-4 w-4 text-indigo-600" />Power Query folding & parameters</h3>
              <button onClick={loadM} disabled={busy.m}
                className="px-3 py-1.5 border border-indigo-200 text-indigo-700 hover:bg-indigo-50 text-xs font-bold rounded-lg disabled:opacity-50 flex items-center gap-1.5 cursor-pointer">
                {busy.m && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Review first 5 queries
              </button>
            </div>
            <ErrorLine k="m" />
            {mSuggestions && Object.entries(mSuggestions).map(([name, res]) => (
              <div key={name} className="text-xs border border-slate-200 rounded-xl p-3 space-y-1">
                <p className="font-mono font-bold text-slate-800">{name}</p>
                {res.error && <p className="text-rose-700">{res.error}</p>}
                {res.suggestions && res.suggestions.length === 0 && <p className="text-slate-500">No issues suggested.</p>}
                {(res.suggestions || []).map((s, i) => (
                  <p key={i} className="text-slate-700"><span className="font-semibold uppercase text-[10px] text-indigo-700 mr-1">{s.type}</span>{s.step ? `${s.step}: ` : ''}{s.issue} <span className="text-slate-500">Fix: {s.fix}</span></p>
                ))}
              </div>
            ))}
          </section>

          <section className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2"><ImageIcon className="h-4 w-4 text-indigo-600" />Screenshot anomaly scan</h3>
              <button onClick={scanScreenshots} disabled={busy.vision}
                className="px-3 py-1.5 border border-indigo-200 text-indigo-700 hover:bg-indigo-50 text-xs font-bold rounded-lg disabled:opacity-50 flex items-center gap-1.5 cursor-pointer">
                {busy.vision && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Scan real screenshots
              </button>
            </div>
            <ErrorLine k="vision" />
            {anomalies && anomalies.message && <p className="text-xs text-slate-500">{anomalies.message}</p>}
            {anomalies && (anomalies.results || []).map((r) => (
              <div key={r.screenshot} className="text-xs border border-slate-200 rounded-xl p-3 space-y-1">
                <p className="font-bold text-slate-800">{r.page_name || r.screenshot}</p>
                {r.error && <p className="text-rose-700">{r.error}</p>}
                {r.anomalies && r.anomalies.length === 0 && <p className="text-emerald-700">No visual anomalies spotted.</p>}
                {(r.anomalies || []).map((a, i) => (
                  <p key={i} className="text-slate-700"><span className="font-semibold uppercase text-[10px] mr-1">{a.severity} {a.type}</span>{a.location ? `${a.location}: ` : ''}{a.description}</p>
                ))}
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
