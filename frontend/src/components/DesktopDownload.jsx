import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Lock, Monitor, X } from 'lucide-react';
import { useEdition } from '../lib/edition.jsx';
import { useDemo } from './ContactDemoModal';

/**
 * "Download Desktop" button. Starts the download from DESKTOP_DOWNLOAD_URL (e.g. a GitHub
 * release asset). Until that link is configured it explains that the download is coming soon.
 */
export default function DesktopDownloadButton({ className, children }) {
  const { desktopDownloadUrl, desktopVersion } = useEdition();
  const { isDemo, openContactDemo } = useDemo();
  const [open, setOpen] = useState(false);
  const content = (
    <>
      {isDemo ? <Lock className="h-4 w-4 flex-shrink-0" /> : <Download className="h-4 w-4 flex-shrink-0" />}
      <span>{children || 'Download Desktop'}</span>
      {desktopVersion && !isDemo && (
        <span className="ml-1 rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white/95 ring-1 ring-white/25">
          v{desktopVersion}
        </span>
      )}
    </>
  );

  if (isDemo) {
    return (
      <button
        type="button"
        className={className}
        title="Locked in Demo version"
        onClick={(e) => {
          e.stopPropagation();
          openContactDemo('Desktop app download is locked in the Demo version. Contact our sales team for full access.');
        }}
      >
        {content}
      </button>
    );
  }

  if (desktopDownloadUrl) {
    const isLocalRoute = desktopDownloadUrl.startsWith('/');
    return (
      <a
        href={desktopDownloadUrl}
        download={isLocalRoute ? 'PBI-QA-Suite.exe' : undefined}
        target={isLocalRoute ? undefined : '_blank'}
        rel={isLocalRoute ? undefined : 'noopener noreferrer'}
        className={className}
        onClick={(e) => {
          e.stopPropagation();
          if (desktopVersion) {
            localStorage.setItem(`pbi_qa_downloaded_rel_${desktopVersion}`, '1');
            window.dispatchEvent(new Event('pbi-qa-desktop-downloaded'));
          }
        }}
      >
        {content}
      </a>
    );
  }
  return (
    <>
      <button type="button" className={className} onClick={(e) => { e.stopPropagation(); setOpen(true); }}>{content}</button>
      {open && <ComingSoonDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function ComingSoonDialog({ onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Portal events still bubble through React parents (the upload card is clickable), so stop them here.
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="desktop-dl-title" onClick={(e) => e.stopPropagation()} className="relative w-full max-w-md rounded-3xl bg-white p-8 text-center shadow-2xl">
        <button type="button" autoFocus onClick={onClose} aria-label="Close" className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="h-5 w-5" /></button>
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600"><Monitor className="h-7 w-7" /></div>
        <h2 id="desktop-dl-title" className="text-xl font-extrabold text-slate-900">Desktop app download coming soon</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          The Windows desktop app is the full version. It checks large Power BI files using your own PC, with the same account and the same reports.
        </p>
      </div>
    </div>,
    document.body,
  );
}
