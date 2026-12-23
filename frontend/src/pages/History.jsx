import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { downloadProtectedFile, qaReportFilename } from '../lib/downloads';
import { useDemo } from '../components/ContactDemoModal';
import { SHOW_POWERBI_SERVICE } from '../lib/features.js';
import {
  History as HistoryIcon, FileText, Download, Lock, Calendar, Loader2, PlayCircle, ShieldAlert,
  CalendarDays, Layers, File, CheckSquare, Activity, Settings,
  LayoutGrid, CheckCircle2, XCircle, PauseCircle, ChevronDown,
} from 'lucide-react';

const METHOD_FILTERS = SHOW_POWERBI_SERVICE
  ? [
      { value: 'all', label: 'All' },
      { value: 'pbix', label: 'PBIX' },
      { value: 'service', label: 'Service' },
    ]
  : [{ value: 'pbix', label: 'PBIX' }];

const STATUS_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'complete', label: 'Success' },
  { value: 'failed', label: 'Failed' },
  { value: 'cancelled', label: 'Cancelled' },
];

const STATUS_STYLES = {
  complete: 'bg-emerald-50 text-emerald-700 border-emerald-300',
  running: 'bg-indigo-50 text-indigo-700 border-indigo-300 animate-pulse',
  queued: 'bg-slate-50 text-slate-700 border-slate-300',
  failed: 'bg-rose-50 text-rose-700 border-rose-300',
  cancelled: 'bg-amber-50 text-amber-700 border-amber-300',
};

const STATUS_ICONS = {
  all: { icon: LayoutGrid, active: 'text-white', idle: 'text-indigo-600' },
  complete: { icon: CheckCircle2, active: 'text-white', idle: 'text-emerald-500' },
  failed: { icon: XCircle, active: 'text-white', idle: 'text-rose-500' },
  cancelled: { icon: PauseCircle, active: 'text-white', idle: 'text-amber-500' },
};

function MethodSelectCard({ options, value, onChange }) {
  return (
    <div className="rounded-2xl bg-gradient-to-br from-white via-indigo-50/40 to-purple-50/40 border border-indigo-200/70 px-4 py-3 shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-[0_10px_28px_-8px_rgba(99,102,241,0.28)]">
      <div className="flex items-center gap-2 mb-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-100/90 text-indigo-600">
          <Layers className="h-4 w-4" />
        </span>
        <span className="text-sm font-extrabold text-slate-900">Method</span>
      </div>
      <div className="relative">
        <select
          aria-label="Method filter"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="appearance-none w-full min-w-[8.5rem] rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-700 pl-4 pr-9 py-2 text-sm font-bold text-white shadow-[0_6px_18px_-4px_rgba(124,58,237,0.5)] hover:shadow-[0_8px_22px_-4px_rgba(124,58,237,0.7)] focus:outline-none focus:ring-2 focus:ring-indigo-400 cursor-pointer transition-all"
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value} className="bg-white text-slate-900 font-semibold">
              {opt.label}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white/90" />
      </div>
    </div>
  );
}

function StatusFilterCard({ options, value, onChange }) {
  return (
    <div className="rounded-2xl bg-gradient-to-br from-white via-indigo-50/40 to-purple-50/40 border border-indigo-200/70 px-4 py-3 shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-[0_10px_28px_-8px_rgba(99,102,241,0.28)]">
      <div className="flex items-center gap-2 mb-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-100/90 text-indigo-600">
          <Activity className="h-4 w-4" />
        </span>
        <span className="text-sm font-extrabold text-slate-900">Status</span>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Status filter">
        {options.map((opt) => {
          const isActive = value === opt.value;
          const meta = STATUS_ICONS[opt.value] || STATUS_ICONS.all;
          const Icon = meta.icon;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange(opt.value)}
              aria-pressed={isActive}
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-bold transition-all duration-200 cursor-pointer ${
                isActive
                  ? 'border-violet-500 bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-700 text-white shadow-[0_6px_18px_-4px_rgba(124,58,237,0.55)]'
                  : 'border-slate-200/90 bg-white text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/50 hover:-translate-y-0.5 hover:shadow-sm'
              }`}
            >
              <Icon className={`h-4 w-4 ${isActive ? meta.active : meta.idle}`} />
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function History() {
  const { isDemo, openContactDemo } = useDemo();
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filters
  const [methodFilter, setMethodFilter] = useState(SHOW_POWERBI_SERVICE ? 'all' : 'pbix');
  const [statusFilter, setStatusFilter] = useState('all');

  useEffect(() => {
    const fetchJobs = async () => {
      try {
        const response = await axios.get('/api/jobs');
        setJobs(response.data);
        // Retry any finished jobs that have not reached the cloud yet (offline earlier, etc.)
        // and fetch the jobs this account ran in the other edition.
        axios.post('/api/sync/pending').then(async ({ data }) => {
          if (data.pulled > 0) setJobs((await axios.get('/api/jobs')).data);
        }).catch(() => {});
      } catch (err) {
        console.error(err);
        setError("Failed to fetch historical test runs from API.");
      } finally {
        setLoading(false);
      }
    };

    fetchJobs();
  }, []);

  const filteredJobs = jobs.filter(job => {
    const matchesMethod = methodFilter === 'all' || job.method === methodFilter;
    const matchesStatus = statusFilter === 'all' || job.status === statusFilter;
    return matchesMethod && matchesStatus;
  });

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-3">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
        <p className="text-sm text-slate-600 font-medium">Loading history logs...</p>
      </div>
    );
  }

  return (
    <div className="w-full bg-gradient-to-b from-indigo-50/60 via-slate-50 to-slate-50">
      <div className="mx-auto max-w-[1400px] space-y-6 px-4 py-8 sm:px-6 lg:px-10">
        {/* Title Header */}
        <div className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 flex-shrink-0 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600 shadow-sm">
              <HistoryIcon className="h-8 w-8" />
            </div>
            <div>
              <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">Testing History Logs</h1>
              <p className="mt-0.5 text-sm text-slate-600">
                Audit history of previous local .pbix analysis runs.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-stretch gap-3">
            <MethodSelectCard options={METHOD_FILTERS} value={methodFilter} onChange={setMethodFilter} />
            <StatusFilterCard options={STATUS_FILTERS} value={statusFilter} onChange={setStatusFilter} />
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800" role="alert">
            {error}
          </div>
        )}

        {/* History table */}
        <div className="premium-card overflow-hidden p-3 hover:translate-y-0">
          {filteredJobs.length === 0 ? (
            <div className="py-16 text-center text-slate-500">
              <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-slate-300" />
              <p className="text-sm font-semibold">No historical test runs found</p>
              <p className="mt-1 text-xs text-slate-400">Try running a new analysis from the QA Test Suite.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead>
                  <tr className="bg-indigo-50/70 text-xs font-bold uppercase tracking-wider text-slate-700">
                    <th className="rounded-l-xl px-5 py-4"><span className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-indigo-500" />Job ID / Run Date</span></th>
                    <th className="px-5 py-4"><span className="flex items-center gap-2"><Layers className="h-4 w-4 text-indigo-500" />Method</span></th>
                    <th className="px-5 py-4"><span className="flex items-center gap-2"><File className="h-4 w-4 text-indigo-500" />Source Object</span></th>
                    <th className="px-5 py-4"><span className="flex items-center gap-2"><CheckSquare className="h-4 w-4 text-indigo-500" />Checks Run</span></th>
                    <th className="px-5 py-4"><span className="flex items-center gap-2"><Activity className="h-4 w-4 text-indigo-500" />Status</span></th>
                    <th className="rounded-r-xl px-5 py-4"><span className="flex items-center justify-end gap-2"><Settings className="h-4 w-4 text-indigo-500" />Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {filteredJobs.map(job => (
                    <tr key={job.job_id} className="transition-colors hover:bg-indigo-50/30">
                      <td className="px-5 py-3.5">
                        <Link
                          to={job.status === 'complete' ? `/jobs/${job.job_id}/report` : `/jobs/${job.job_id}/status`}
                          className="block font-mono text-sm font-bold text-indigo-600 hover:underline"
                        >
                          {job.job_id.substring(0, 8)}...
                        </Link>
                        <span className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                          <Calendar className="h-3.5 w-3.5" />
                          {new Date(job.started_at).toLocaleString()}
                        </span>
                      </td>

                      <td className="px-5 py-3.5">
                        <span className={`inline-block min-w-[4.5rem] rounded-md border px-3 py-1 text-center text-xs font-bold uppercase ${
                          job.method === 'pbix' ? 'border-sky-200 bg-sky-50 text-sky-800' : 'border-purple-200 bg-purple-50 text-purple-800'
                        }`}>
                          {job.method}
                        </span>
                      </td>

                      <td className="max-w-xs px-5 py-3.5">
                        <p className="truncate font-medium text-slate-800" title={job.source}>{job.source}</p>
                      </td>

                      <td className="px-5 py-3.5">
                        {job.status === 'complete' ? (
                          <div className="flex gap-1.5 text-xs font-bold whitespace-nowrap">
                            <span className="rounded-md border border-emerald-100 bg-emerald-50 px-2.5 py-1 text-emerald-700">
                              {job.summary.passed} Pass
                            </span>
                            {job.summary.warnings > 0 && (
                              <span className="rounded-md border border-amber-100 bg-amber-50 px-2.5 py-1 text-amber-700">
                                {job.summary.warnings} Warn
                              </span>
                            )}
                            {job.summary.failed > 0 && (
                              <span className="rounded-md border border-rose-100 bg-rose-50 px-2.5 py-1 text-rose-700">
                                {job.summary.failed} Fail
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>

                      <td className="px-5 py-3.5">
                        <span className={`inline-block rounded-full border px-3 py-1 text-xs font-bold uppercase tracking-wide ${STATUS_STYLES[job.status] || STATUS_STYLES.queued}`}>
                          {job.status}
                        </span>
                      </td>

                      <td className="px-5 py-3.5">
                        <div className="flex justify-end gap-2">
                          {job.status === 'complete' ? (
                            <>
                              <Link
                                to={`/jobs/${job.job_id}/report`}
                                className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 shadow-sm transition-colors hover:border-indigo-300 hover:text-indigo-600"
                                title="View Report"
                                aria-label="View report"
                              >
                                <FileText className="h-4 w-4" />
                              </Link>
                              <button
                                onClick={() => {
                                  if (isDemo) {
                                    openContactDemo('Report downloads (PDF & Excel) are locked in the Demo version. Contact our sales team for full access.');
                                    return;
                                  }
                                  downloadProtectedFile(`/api/jobs/${job.job_id}/report.pdf`, qaReportFilename(job.source || job.input_target, job.job_id, 'pdf')).catch(() => setError('Unable to download the PDF report.'));
                                }}
                                className={`rounded-lg border p-2 shadow-sm transition-colors ${isDemo ? 'border-amber-200 bg-amber-50/50 text-amber-600 hover:border-amber-300' : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-600'}`}
                                title={isDemo ? 'Locked in Demo version' : 'Download PDF'}
                                aria-label="Download PDF report"
                              >
                                {isDemo ? <Lock className="h-4 w-4" /> : <Download className="h-4 w-4" />}
                              </button>
                            </>
                          ) : (
                            <Link
                              to={`/jobs/${job.job_id}/status`}
                              className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 shadow-sm hover:text-indigo-600"
                              title="Track Progress"
                              aria-label="Track progress"
                            >
                              <PlayCircle className="h-4 w-4" />
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
