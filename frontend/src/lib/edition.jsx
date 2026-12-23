import React, { createContext, useContext, useEffect, useState } from 'react';
import axios from 'axios';
import { isDesktopHost, getDesktopApi } from './desktop.js';

/**
 * Which edition is this: Web Lite (cloud, small files) or Desktop Heavy (the Windows app)?
 * The backend is the authority (/api/health). Until it answers, and if it cannot be reached,
 * the build-time values below are used so the UI always renders.
 */
const env = import.meta.env;
const FALLBACK = {
  isDesktop: env.VITE_EDITION ? env.VITE_EDITION === 'desktop_heavy' : isDesktopHost(),
  demoOnly: env.VITE_DEMO_ONLY === 'true',
  maxUploadMb: Number(env.VITE_WEB_MAX_UPLOAD_MB) || (isDesktopHost() ? 200 : 25),
  desktopDownloadUrl: env.VITE_DESKTOP_DOWNLOAD_URL || '',
  desktopVersion: '',
  webAppUrl: env.VITE_WEB_APP_URL || '',
};

let request = null;

/** Resolves to the edition; never rejects. Shared by every caller. */
export function loadEdition() {
  request ??= axios.get('/api/health', { timeout: 60000 }).then(({ data }) => ({
    isDesktop: Boolean(data.is_desktop),
    demoOnly: Boolean(data.demo_only) || FALLBACK.demoOnly,
    maxUploadMb: data.max_upload_mb || FALLBACK.maxUploadMb,
    desktopDownloadUrl: data.desktop_download_url || FALLBACK.desktopDownloadUrl,
    desktopVersion: data.desktop_version || '',
    webAppUrl: data.web_app_url || FALLBACK.webAppUrl,
  })).catch(() => {
    request = null; // let the next caller retry
    return FALLBACK;
  });
  return request;
}

const EditionContext = createContext({ ...FALLBACK, ready: false });

export function EditionProvider({ children }) {
  const [edition, setEdition] = useState({ ...FALLBACK, ready: false });
  useEffect(() => {
    let active = true;
    loadEdition().then((value) => { if (active) setEdition({ ...value, ready: true }); });
    return () => { active = false; };
  }, []);
  return <EditionContext.Provider value={edition}>{children}</EditionContext.Provider>;
}

export const useEdition = () => useContext(EditionContext);

/** Open a link in the system browser (desktop app) or a new tab (web). */
export async function openExternal(url) {
  const desktop = await getDesktopApi();
  if (desktop?.open_external_url) return desktop.open_external_url(url);
  return Boolean(window.open(url, '_blank', 'noopener'));
}
