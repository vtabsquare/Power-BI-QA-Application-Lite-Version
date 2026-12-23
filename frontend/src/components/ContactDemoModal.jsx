import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { Check, Copy, ExternalLink, Lock, Mail, ShieldCheck, Sparkles, X } from 'lucide-react';
import { DEMO_EMAIL, useAuth } from '../contexts/AuthContext';
import { useEdition } from '../lib/edition.jsx';

export const DEMO_CONTACT_EMAIL = 'contactsales@gmail.com';
export const DEMO_WEBSITE_URL = import.meta.env.VITE_WEBSITE_URL || 'https://www.vtabsquare.com';

const DemoContext = createContext({
  isDemo: false,
  demoUploadUsed: false,
  refreshDemoStatus: async () => {},
  openContactDemo: () => {},
});

export function DemoProvider({ children }) {
  const { user, session } = useAuth();
  const { isDesktop } = useEdition();
  const isDemo = Boolean(!isDesktop && user?.email && user.email.toLowerCase() === DEMO_EMAIL);

  const [demoUploadUsed, setDemoUploadUsed] = useState(false);
  const [modalReason, setModalReason] = useState(null);

  const refreshDemoStatus = useCallback(async () => {
    if (!isDemo || !session?.access_token) {
      setDemoUploadUsed(false);
      return;
    }
    try {
      const { data } = await axios.get('/api/auth/demo-status', {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      setDemoUploadUsed(Boolean(data?.upload_used));
    } catch {
      // Keep current state on transient errors
    }
  }, [isDemo, session?.access_token]);

  useEffect(() => {
    refreshDemoStatus();
  }, [refreshDemoStatus]);

  const openContactDemo = useCallback((reason) => {
    setModalReason(
      reason || 'This feature is restricted in the Demo version. Contact our sales team for full access.'
    );
  }, []);

  return (
    <DemoContext.Provider value={{ isDemo, demoUploadUsed, refreshDemoStatus, openContactDemo }}>
      {children}
      {modalReason && <ContactDemoModal reason={modalReason} onClose={() => setModalReason(null)} />}
    </DemoContext.Provider>
  );
}

export const useDemo = () => useContext(DemoContext);

function ContactDemoModal({ reason, onClose }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleCopyEmail = () => {
    navigator.clipboard?.writeText(DEMO_CONTACT_EMAIL);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-slate-950/60 backdrop-blur-xs p-4 overflow-y-auto"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="contact-demo-title"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-2xl rounded-3xl bg-white shadow-2xl border border-emerald-100 overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 sm:px-8 pt-6 pb-5 border-b border-slate-100">
          <div className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-700">
              <Lock className="h-3 w-3" />
              Demo Version
            </span>
            <button
              type="button"
              autoFocus
              onClick={onClose}
              aria-label="Close"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <h2 id="contact-demo-title" className="mt-3 text-xl sm:text-2xl font-extrabold text-slate-900">
            Demo Mode — Ready for Full Access!
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{reason}</p>
        </div>

        {/* Body */}
        <div className="p-6 sm:p-8 space-y-5 bg-slate-50/40">
          {/* 2-Column Comparison */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Left: Included in Demo */}
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-emerald-700">
                <Check className="h-4 w-4 shrink-0" />
                <span>Included in Demo</span>
              </div>
              <ul className="space-y-2 text-xs sm:text-[13px] text-slate-700">
                <li className="flex items-start gap-2">
                  <Check className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                  <span><strong>1 .pbix Upload</strong> &amp; interactive QA analysis per IP</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                  <span><strong>DAX, Power Query (M)</strong> &amp; Data Model audits</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                  <span><strong>Sheet-Wise Visuals</strong>, font &amp; alignment checks</span>
                </li>
              </ul>
            </div>

            {/* Right: Enterprise Edition */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-emerald-700">
                <Lock className="h-4 w-4 shrink-0" />
                <span>Enterprise Edition (Full Access)</span>
              </div>
              <ul className="space-y-2 text-xs sm:text-[13px] text-slate-700">
                <li className="flex items-start gap-2">
                  <Lock className="h-4 w-4 shrink-0 text-amber-500 mt-0.5" />
                  <span><strong>PDF &amp; Excel</strong> full QA report downloads</span>
                </li>
                <li className="flex items-start gap-2">
                  <Lock className="h-4 w-4 shrink-0 text-amber-500 mt-0.5" />
                  <span><strong>Unlimited .pbix</strong> uploads &amp; full job history</span>
                </li>
                <li className="flex items-start gap-2">
                  <Lock className="h-4 w-4 shrink-0 text-amber-500 mt-0.5" />
                  <span><strong>Desktop App (.exe)</strong> for large files (200+ MB)</span>
                </li>
              </ul>
            </div>
          </div>

          {/* Bottom Sales CTA Card */}
          <div className="rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/70 via-white to-teal-50/60 p-5 space-y-4">
            <div className="flex items-start gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md shadow-emerald-500/25">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                  Ready to validate your full BI environment?
                </h3>
                <p className="mt-1 text-xs sm:text-[13px] leading-relaxed text-slate-600">
                  Contact our sales team for enterprise licensing, private on-prem / cloud deployment, and full production access.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-emerald-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <Mail className="h-4 w-4 shrink-0 text-emerald-600" />
                <span className="text-sm font-bold text-slate-800 truncate">{DEMO_CONTACT_EMAIL}</span>
                <button
                  type="button"
                  onClick={handleCopyEmail}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                >
                  <Copy className="h-3 w-3" />
                  {copied ? 'Copied!' : 'Copy'}
                </button>
              </div>

              <a
                href={`mailto:${DEMO_CONTACT_EMAIL}?subject=${encodeURIComponent('BI QA Pro - Full Access / Demo Inquiry')}`}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-md shadow-emerald-500/25 hover:from-emerald-500 hover:to-teal-500 transition-all"
              >
                <span>Contact Sales</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-4 px-6 sm:px-8 py-4 border-t border-slate-100 bg-white">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>VTAB Square BI QA Pro v2.0</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
