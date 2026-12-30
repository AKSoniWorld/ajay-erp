/** The one rule for mobile numbers, used by the server, the web panel and the till without internet. The Android app has the same one (utils/Mobile.java). */
export const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;
export const MOBILE_RULE = 'A mobile number has 10 digits and starts with 6, 7, 8 or 9';

/**
 * The number as it is kept: 10 digits. Spaces, dashes and brackets go, and so does +91, 91 or 0 in front, so a number can be pasted
 * from the phone's contacts or from WhatsApp. Digits typed on a Hindi keyboard become ordinary ones. Anything else stays, so it is refused.
 */
export function cleanMobile(text: string): string {
  const t = text.replace(/[\u0966-\u096f]/g, d => String(d.charCodeAt(0) - 0x966)).replace(/[\s\u200b-\u206f().+-]/g, '');
  return t.replace(/^(?:0091|091|91|0)(?=\d{10}$)/, '');
}

/** What is wrong with a number, in words for the person who types it, or null. An empty text is wrong too: where the number is optional, do not ask. */
export function mobileProblem(text: string | null | undefined): string | null {
  const t = cleanMobile(text ?? '');
  if (!t) return 'Enter the mobile number';
  if (!/^\d+$/.test(t)) return 'A mobile number has only digits';
  if (!/^[6-9]/.test(t)) return 'A mobile number starts with 6, 7, 8 or 9';
  if (t.length !== 10) return `A mobile number has 10 digits, this one has ${t.length}`;
  return null;
}
