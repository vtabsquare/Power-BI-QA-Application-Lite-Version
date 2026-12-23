import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Download, Lock, Sparkles, X } from 'lucide-react';
import { openExternal, useEdition } from '../lib/edition.jsx';
import { useDemo } from './ContactDemoModal';

export default function DesktopUpdateBanner() {
  const { isDesktop } = useEdition();
  const { isDemo, openContactDemo } = useDemo();
  const [release, setRelease] = useState(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let active = true;
    axios.get('/api/desktop/latest-release', { timeout: 8000 })
      .then(({ data }) => {
        if (!active || !data?.version) return;
        const downloadedKey = `pbi_qa_downloaded_rel_${data.version}`;
        if (localStorage.getItem(downloadedKey) === '1') return;
        if (isDesktop && !data.update_available) return;
        setRelease(data);
      })
      .catch(() => {});
    const onDownloaded = () => setDismissed(true);
    window.addEventListener('pbi-qa-desktop-downloaded', onDownloaded);
    return () => {
      active = false;
      window.removeEventListener('pbi-qa-desktop-downloaded', onDownloaded);
    };
  }, [isDesktop]);

  if (!release || dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
  };

  const handleDownload = () => {
    if (isDemo) {
      openContactDemo('Desktop app download is locked in the Demo version. Contact our sales team for full access.');
      return;
    }
    localStorage.setItem(`pbi_qa_downloaded_rel_${release.version}`, '1');
    setDismissed(true);
    const url = release.download_url || release.release_url;
    if (url) openExternal(url);
  };

  return (
    <div className="w-full bg-gradient-to-r from-indigo-600 via-violet-600 to-indigo-600 text-white px-4 py-2 text-xs font-medium shadow-sm">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="h-4 w-4 shrink-0 text-amber-300" />
          <span className="truncate">
            {isDesktop
              ? `New version v${release.version} is released (current: v${release.current_version}). Would you like to update now?`
              : `New Desktop Heavy v${release.version} is released! Would you like to download it?`}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1 text-xs font-bold text-indigo-700 hover:bg-indigo-50 cursor-pointer"
          >
            {isDemo ? <Lock className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
            {isDesktop ? 'Update Now' : 'Download'}
          </button>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Dismiss update banner"
            className="rounded-md p-1 text-white/80 hover:bg-white/15 hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
