import type { Paper } from '@ajay/shared';
import { apiBlob } from './api';
import { fileNameOf, giveToPhone, phone } from './phone';

/** Opens a server PDF in a new tab (the tab is opened first so the browser's pop-up blocker allows it). */
export async function openPdf(path: string, size?: Paper) {
  const full = size ? `${path}${path.includes('?') ? '&' : '?'}size=${size}` : path;
  if (phone) return giveToPhone(await apiBlob(full), fileNameOf(path), 'open');
  const tab = window.open('', '_blank');
  try {
    const url = URL.createObjectURL(await apiBlob(full));
    if (tab) tab.location.href = url; else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) { tab?.close(); throw e; }
}

/** Opens a PDF the server draws from what we send (e.g. a template preview before saving). */
export async function openPdfFrom(path: string, body: object) {
  if (phone) return giveToPhone(await apiBlob(path, body), fileNameOf(path), 'open');
  const tab = window.open('', '_blank');
  try {
    const url = URL.createObjectURL(await apiBlob(path, body));
    if (tab) tab.location.href = url; else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) { tab?.close(); throw e; }
}

/** Downloads a server file (CSV, PDF…) with the sign-in token. */
export async function downloadFile(path: string, filename: string) {
  const blob = await apiBlob(path);
  if (phone) return giveToPhone(blob, filename, 'share');
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
