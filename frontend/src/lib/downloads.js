import axios from 'axios';
import { supabase } from './supabase.js';
import { getDesktopApi } from './desktop.js';

/**
 * Build a clean `<PBIX_Name>_QA_Testing.<ext>` filename from the report source name.
 */
export function qaReportFilename(sourceName, jobId, ext) {
  const raw = String(sourceName || '').split(/[\\/]/).pop().trim();
  const base = raw.replace(/\.pbix$/i, '').replace(/[<>:"/\\|?*]+/g, '_').trim();
  return base ? `${base}_QA_Testing.${ext}` : `PBI_QA_Report_${jobId}.${ext}`;
}

/**
 * Download an authenticated API file.
 * - Desktop app (PyWebView): native Windows "Save As" dialog; the file is written straight to disk.
 * - Web: fetch as Blob and trigger a browser download.
 * Resolves to { saved, path?, cancelled? }. Rejects on failure.
 */
export async function downloadProtectedFile(url, filename) {
  const desktop = await getDesktopApi();
  if (desktop?.save_report_file) {
    const { data: { session } } = await supabase.auth.getSession();
    const result = await desktop.save_report_file(url, filename, session?.access_token || null);
    if (result && result.error) {
      throw new Error(result.error);
    }
    return result || { saved: false };
  }

  const response = await axios.get(url, { responseType: 'blob' });
  const objectUrl = URL.createObjectURL(response.data);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
  return { saved: true };
}
