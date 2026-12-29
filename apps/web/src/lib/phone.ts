import type { AuthUser } from '@ajay/shared';

/**
 * The Android app shows the pages of the ERP in a window of its own (its menu "Advanced") and gives that window `window.AjayApp`.
 * Then the app's sign-in and branch are used, PDFs and prints go to the phone, and nothing is kept for work without internet:
 * the app has its own screens for that. In a normal browser `phone` is undefined and nothing here is used.
 *
 * The other side is ErpPageActivity.java in the app's repository. Change both together.
 */
interface Bridge {
  /** JSON of PhoneSession. */
  session(): string;
  /** Asks for a new access token; the answer comes to window.ajayRenewed. */
  renew(rejected: string): void;
  /** The ERP ended the session: the app goes to its own sign-in. */
  signedOut(): void;
  /** These pages know the app. (The app also looks for /in-app.json first: an ERP from before does not have it, and has to be updated.) */
  ready(): void;
  title(text: string): void;
  /** Entries made on these pages that the ERP has not confirmed yet. */
  waiting(count: number): void;
  file(base64: string, name: string, type: string, action: 'open' | 'share', text: string): void;
  print(html: string, name: string): void;
}
export interface PhoneSession { user: AuthUser; accessToken: string | null; branchId: string | null }
type Renewed = { state: 'ok'; accessToken: string } | { state: 'denied' | 'offline' };

export const phone: Bridge | undefined = typeof window === 'undefined' ? undefined : (window as any).AjayApp;

export function phoneSession(): PhoneSession | null {
  try { const s = JSON.parse(phone!.session()); return s?.user?.id ? s : null; } catch { return null; }
}

/** The app renews its own sign-in and passes the new token on. Two parties using one refresh code would end the session. */
export const renewFromPhone = (rejected: string | null) => new Promise<Renewed>(done => {
  const timer = setTimeout(() => done({ state: 'offline' }), 45_000);
  (window as any).ajayRenewed = (r: Renewed) => { clearTimeout(timer); done(r); };
  phone!.renew(rejected ?? '');
});

const base64 = (blob: Blob) => new Promise<string>((ok, bad) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).replace(/^[^,]*,/, '')); r.onerror = () => bad(new Error('The file could not be read'));
  r.readAsDataURL(blob);
});
/** Opens a file with an app of the phone, or its share list (WhatsApp, Drive, e-mail…). */
export async function giveToPhone(blob: Blob, name: string, action: 'open' | 'share', text = '') {
  phone!.file(await base64(blob), name, blob.type || 'application/octet-stream', action, text);
}

/** /loans/65f…/receipt/pdf?size=A5 → loans-receipt.pdf */
export const fileNameOf = (path: string) => `${path.split('?')[0].split('/').filter(p => p && p !== 'pdf' && !/^[0-9a-f]{24}$/.test(p)).join('-') || 'file'}.pdf`;
