import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Compass, Sparkles, X } from 'lucide-react';
import { useDemo } from './ContactDemoModal';

const TOUR_STEPS = {
  home: [
    {
      num: 1,
      selector: '[data-tour="enter-qa-suite"]',
      title: 'Enter QA Testing Suite',
      description: 'Click here to open the QA Test Suite and upload your Power BI (.pbix) file for automated validation.',
    },
  ],
  upload: [
    {
      num: 2,
      selector: '[data-tour="select-pbix"]',
      title: 'Select .pbix File',
      description: 'Browse or drag-and-drop your Power BI (.pbix) report here (up to 25 MB; 1 free upload per IP in Demo mode).',
    },
    {
      num: 3,
      selector: '[data-tour="run-qa-suite"]',
      title: 'Run QA Test Suite',
      description: 'After selecting your .pbix file, click Run QA Test Suite to start all 15+ automated QA checks.',
    },
  ],
  report: [
    {
      num: 4,
      selector: '[data-tour="report-overview"]',
      title: 'Overview',
      description: 'Start here for an executive summary of total checks, passed, warnings, failed counts, and category breakdown.',
    },
    {
      num: 5,
      selector: '[data-tour="report-power-query"]',
      title: 'Power Query (M)',
      description: 'Review Power Query (M) step naming standards, query folding, and transformation best practices.',
    },
    {
      num: 6,
      selector: '[data-tour="report-data-model"]',
      title: 'Data Model & Schema',
      description: 'Inspect data model structure, relationships, and schema-level QA findings.',
    },
    {
      num: 7,
      selector: '[data-tour="report-sheets"]',
      title: 'Report Sheets (Pages)',
      description: 'Select any report page here to inspect visuals, connected DAX measures, fonts, alignment, and page-level checks.',
    },
    {
      num: 8,
      selector: '[data-tour="report-not-used"]',
      title: 'Not Used On Any Page',
      description: 'Identify unused measures and columns in your model that can be cleaned up to improve performance.',
    },
    {
      num: 9,
      selector: '[data-tour="report-visual-regression"]',
      title: 'Visual Pixel Regression',
      description: 'Check visual layout consistency, clipping, truncation, and pixel regression diagnostics.',
    },
    {
      num: 10,
      selector: '[data-tour="report-dax-performance"]',
      title: 'DAX Performance & SE/FE',
      description: 'Analyze Storage Engine (SE) vs Formula Engine (FE) workload and spot slow DAX measures.',
    },
    {
      num: 11,
      selector: '[data-tour="report-mobile-layout"]',
      title: 'Mobile Layout Validation',
      description: 'Verify phone/mobile layout configuration and responsiveness across your report pages.',
    },
    {
      num: 12,
      selector: '[data-tour="report-exports"]',
      title: 'Excel & PDF Reports',
      description: 'Download full QA reports in Excel or PDF format (locked in Demo mode — contact sales for full access).',
    },
  ],
};

function computeTooltipPosition(rect) {
  const cardW = Math.min(340, window.innerWidth - 24);
  const cardH = 210;
  const gap = 14;

  // Prefer right side if there is enough room (ideal for left sidebar items)
  if (rect.right + gap + cardW <= window.innerWidth - 12) {
    return {
      top: Math.max(12, Math.min(rect.top, window.innerHeight - cardH - 12)),
      left: rect.right + gap,
      width: cardW,
    };
  }
  // Otherwise below if room
  if (rect.bottom + gap + cardH <= window.innerHeight - 12) {
    return {
      top: rect.bottom + gap,
      left: Math.max(12, Math.min(rect.left, window.innerWidth - cardW - 12)),
      width: cardW,
    };
  }
  // Otherwise above
  return {
    top: Math.max(12, rect.top - cardH - gap),
    left: Math.max(12, Math.min(rect.left, window.innerWidth - cardW - 12)),
    width: cardW,
  };
}

export default function DemoGuidedTour({ page, ready = true }) {
  const { isDemo } = useDemo();
  const [open, setOpen] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState(null);
  const [scrollHint, setScrollHint] = useState(null); // 'up' | 'down' | null
  const [domTick, setDomTick] = useState(0);

  const storageKey = `pbi_qa_demo_tour_done_${page}`;

  useEffect(() => {
    if (!open || !isDemo) return undefined;
    const observer = new MutationObserver(() => setDomTick((t) => t + 1));
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [open, isDemo]);

  const steps = useMemo(() => {
    if (!isDemo || !ready) return [];
    return (TOUR_STEPS[page] || []).filter((s) => document.querySelector(s.selector));
  }, [isDemo, ready, page, open, domTick]);

  useEffect(() => {
    if (!open) return;
    if (steps.length > 0 && stepIdx >= steps.length) {
      setStepIdx(steps.length - 1);
    }
  }, [open, steps.length, stepIdx]);

  useEffect(() => {
    if (!isDemo || !ready) return;
    if (localStorage.getItem(storageKey) === '1') return;
    const timer = setTimeout(() => {
      const available = (TOUR_STEPS[page] || []).filter((s) => document.querySelector(s.selector));
      if (available.length > 0) {
        setStepIdx(0);
        setOpen(true);
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [isDemo, ready, page, storageKey]);

  useEffect(() => {
    if (!isDemo) return undefined;
    const onReplay = () => {
      const available = (TOUR_STEPS[page] || []).filter((s) => document.querySelector(s.selector));
      if (available.length > 0) {
        setStepIdx(0);
        setOpen(true);
      }
    };
    window.addEventListener('pbi-qa-start-tour', onReplay);
    return () => window.removeEventListener('pbi-qa-start-tour', onReplay);
  }, [isDemo, page]);

  const safeIdx = steps.length > 0 ? Math.min(stepIdx, steps.length - 1) : 0;
  const currentStep = steps[safeIdx] || null;

  const measure = useCallback(() => {
    if (!open || !currentStep) {
      setRect(null);
      return;
    }
    const el = document.querySelector(currentStep.selector);
    if (!el) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    const hint = r.bottom > window.innerHeight - 10 ? 'down' : r.top < 10 ? 'up' : null;
    setScrollHint(hint);
    setRect({
      top: r.top,
      left: r.left,
      right: r.right,
      bottom: r.bottom,
      width: r.width,
      height: r.height,
    });
  }, [open, currentStep]);

  useEffect(() => {
    if (!open || !currentStep) return undefined;
    const el = document.querySelector(currentStep.selector);
    if (el) {
      el.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
    }
    measure();
    const t1 = setTimeout(measure, 100);
    const t2 = setTimeout(measure, 350);
    const t3 = setTimeout(measure, 700);
    let rafId = null;
    const scheduleMeasure = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        measure();
      });
    };
    window.addEventListener('resize', scheduleMeasure);
    window.addEventListener('scroll', scheduleMeasure, true);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('scroll', scheduleMeasure, true);
    };
  }, [open, currentStep, measure]);

  if (!isDemo || !open || !currentStep || !rect) return null;

  const finish = () => {
    localStorage.setItem(storageKey, '1');
    setOpen(false);
  };

  const tooltipPos = computeTooltipPosition(rect);
  const pad = 6;
  const spotTop = Math.max(0, rect.top - pad);
  const spotLeft = Math.max(0, rect.left - pad);
  const spotWidth = rect.width + pad * 2;
  const spotHeight = rect.height + pad * 2;
  const spotRight = spotLeft + spotWidth;
  const spotBottom = spotTop + spotHeight;

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[70]" aria-live="polite">
      {/* 4 backdrop panels leaving the spotlight cutout OPEN for single-click pass-through */}
      <div className="pointer-events-auto fixed left-0 right-0 top-0 bg-slate-950/55" style={{ height: spotTop }} onClick={finish} />
      <div className="pointer-events-auto fixed left-0 right-0 bottom-0 bg-slate-950/55" style={{ top: spotBottom }} onClick={finish} />
      <div className="pointer-events-auto fixed left-0 bg-slate-950/55" style={{ top: spotTop, width: spotLeft, height: spotHeight }} onClick={finish} />
      <div className="pointer-events-auto fixed right-0 bg-slate-950/55" style={{ top: spotTop, left: spotRight, height: spotHeight }} onClick={finish} />

      {/* Spotlight highlight ring (pointer-events-none so clicks hit the real button directly) */}
      <div
        className="pointer-events-none fixed rounded-2xl border-2 border-indigo-400 transition-all duration-200"
        style={{
          top: spotTop,
          left: spotLeft,
          width: spotWidth,
          height: spotHeight,
          boxShadow: '0 0 24px rgba(129, 140, 248, 0.75)',
        }}
      />

      {/* Tooltip card */}
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        style={{ top: tooltipPos.top, left: tooltipPos.left, width: tooltipPos.width }}
        className="pointer-events-auto fixed z-[71] rounded-2xl bg-white p-5 shadow-2xl border border-indigo-100 transition-all duration-200"
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
            <Sparkles className="h-3 w-3 text-indigo-600" />
            Step {currentStep.num} of 12
          </span>
          <button
            type="button"
            onClick={finish}
            aria-label="Skip tour"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <h3 className="text-base font-extrabold text-slate-900">{currentStep.title}</h3>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{currentStep.description}</p>
        {scrollHint && (
          <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-1 text-[11px] font-bold text-amber-700">
            {scrollHint === 'down' ? <ArrowDown className="h-3.5 w-3.5" /> : <ArrowUp className="h-3.5 w-3.5" />}
            <span>{scrollHint === 'down' ? 'Scroll down to view' : 'Scroll up to view'}</span>
          </div>
        )}

        <div className="mt-4 flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
          <button
            type="button"
            onClick={finish}
            className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            Skip tour
          </button>
          <div className="flex items-center gap-2">
            {stepIdx > 0 && (
              <button
                type="button"
                onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Back
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (stepIdx < steps.length - 1) setStepIdx((i) => i + 1);
                else finish();
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm hover:from-indigo-500 hover:to-violet-500 cursor-pointer"
            >
              {stepIdx < steps.length - 1 ? (
                <>
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </>
              ) : (
                'Done'
              )}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function DemoTourButton() {
  const { isDemo } = useDemo();
  if (!isDemo) return null;
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event('pbi-qa-start-tour'))}
      className="flex items-center gap-1.5 rounded-lg border border-amber-300/40 bg-amber-400/15 px-2.5 py-1.5 text-xs font-bold text-amber-200 hover:bg-amber-400/25 cursor-pointer"
      title="Replay Demo Guided Tour"
    >
      <Compass className="h-3.5 w-3.5" />
      <span className="hidden xl:inline">Tour</span>
    </button>
  );
}
