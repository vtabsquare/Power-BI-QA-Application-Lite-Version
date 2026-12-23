/**
 * Bridge to the Windows desktop shell (desktop.py, PyWebView js_api).
 *
 * desktop.py opens the UI at /?desktop=1; main.jsx remembers that in sessionStorage for the
 * lifetime of the window. window.pywebview.api is injected shortly after page load and
 * announced with the 'pywebviewready' event, so callers await getDesktopApi().
 */
const FLAG = 'pbi_qa_desktop';

export function rememberDesktopLaunch() {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  if (params.get('desktop') === '1') {
    sessionStorage.setItem(FLAG, '1');
    params.delete('desktop');
    const qs = params.toString();
    window.history.replaceState({}, document.title, window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash);
  }
}

/** The desktop app is always served from this PC; a hosted web page never is. */
export const isLoopbackHost = typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname);

export function isDesktopHost() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.pywebview) || sessionStorage.getItem(FLAG) === '1';
}

export function getDesktopApi(timeoutMs = 3000) {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.pywebview?.api) return Promise.resolve(window.pywebview.api);
  if (!isDesktopHost()) return Promise.resolve(null);

  return new Promise((resolve) => {
    const done = () => resolve(window.pywebview?.api || null);
    const timer = setTimeout(() => {
      window.removeEventListener('pywebviewready', onReady);
      done();
    }, timeoutMs);
    function onReady() {
      clearTimeout(timer);
      done();
    }
    window.addEventListener('pywebviewready', onReady, { once: true });
  });
}
