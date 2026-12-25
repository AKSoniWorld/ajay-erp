/** How money is paid. BANK = bank transfer (NEFT, RTGS, IMPS) or cheque; its number goes into `ref`. */
export const PAY_MODES = ['CASH', 'UPI', 'CARD', 'BANK'] as const;
export type PayMode = (typeof PAY_MODES)[number];
export const PAY_MODE_LABEL: Record<PayMode, string> = { CASH: 'Cash', UPI: 'UPI', CARD: 'Card', BANK: 'Bank / cheque' };
export const payModeLabel = (mode?: string) => PAY_MODE_LABEL[mode as PayMode] ?? mode ?? '';

// ---- UPI ----
/** A UPI ID (VPA): name@bank. */
export const UPI_ID_REGEX = /^[A-Za-z0-9._-]{2,100}@[A-Za-z][A-Za-z0-9.-]{1,60}$/;
export interface UpiAccount { id: string; name?: string }
/** What the QR holds: any UPI app opens with the shop's ID and, when given, the exact amount filled in. */
export function upiLink(u: UpiAccount, amountPaise?: number, note?: string): string {
  const q: string[] = [`pa=${encodeURIComponent(u.id).replace(/%40/g, '@')}`];
  if (u.name) q.push(`pn=${encodeURIComponent(u.name)}`);
  if (amountPaise && amountPaise > 0) q.push(`am=${(amountPaise / 100).toFixed(2)}`);
  q.push('cu=INR');
  if (note) q.push(`tn=${encodeURIComponent(note.slice(0, 50))}`);
  return `upi://pay?${q.join('&')}`;
}

// ---- GSTIN of a customer ----
/** Letters and digits in capitals without spaces. */
export const cleanTaxId = (text: string) => text.replace(/\s/g, '').toUpperCase();
const GST_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** The last character of a GSTIN is a check character over the first 14, so a typing mistake is found at once. */
export function gstinCheckChar(first14: string): string {
  const sum = [...first14].reduce((s, c, i) => { const p = GST_CHARS.indexOf(c) * (i % 2 ? 2 : 1); return s + Math.floor(p / 36) + (p % 36); }, 0);
  return GST_CHARS[(36 - (sum % 36)) % 36];
}
/** What is wrong with a customer's GSTIN, or null. Characters 3 to 12 are the holder's PAN. */
export function gstinProblem(gstin: string, pan?: string | null): string | null {
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(gstin)) return 'A GSTIN has 15 characters, like 20ABCDE1234F1Z5';
  if (gstinCheckChar(gstin.slice(0, 14)) !== gstin[14]) return 'This GSTIN has a typing mistake: its last character does not fit the others';
  if (pan && gstin.slice(2, 12) !== pan) return 'This GSTIN belongs to another PAN than the one entered';
  return null;
}

// ---- today's rate ----
const IST_MS = 19_800_000;
/** The calendar day in India, YYYY-MM-DD. */
export const indianDay = (at: Date | string | number = Date.now()) => new Date(new Date(at).getTime() + IST_MS).toISOString().slice(0, 10);
export const RATE_GRADES = ['GOLD_24K', 'GOLD_22K', 'GOLD_18K', 'SILVER'] as const;
export const rateGradeLabel = (key: string) => (key === 'SILVER' ? 'Silver' : `Gold ${key.replace('GOLD_', '')}`);
export interface OldRate { key: string; label: string; day: string }
type RateCells = Record<string, Partial<Record<string, { at?: string | Date; ratePerGramPaise: number } | null>> | undefined> | null | undefined;
/** Selling rates that were last set before today (in India). `grades`: only these, for example the ones on a bill. */
export function ratesNotSetToday(rates: RateCells, now: Date | number = Date.now(), grades?: string[]): OldRate[] {
  const today = indianDay(now);
  return RATE_GRADES.filter(k => !grades || grades.includes(k)).flatMap(key => {
    const at = rates?.[key]?.SALE?.at, day = at ? indianDay(at) : '';
    return day && day < today ? [{ key, label: rateGradeLabel(key), day }] : [];
  });
}
