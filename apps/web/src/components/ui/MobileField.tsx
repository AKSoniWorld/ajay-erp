import { cleanMobile, mobileProblem } from '@ajay/shared';
import { useState } from 'react';
import { Field, Input } from './Field';

/** What was typed as the number is kept: only digits, without +91 or 0 in front. */
const typed = (text: string) => cleanMobile(text.replace(/[^\d\u0966-\u096f]/g, ''));
/** Whether a form may be saved with this number. */
export const mobileOk = (value: string, optional = false) => (optional && value === '') || !mobileProblem(value);

/**
 * The field for a mobile number, the same in every form: a number pasted with +91, 0 or spaces is cleaned, and what is wrong is said below it,
 * as soon as it is certain or the field is left.
 */
export function MobileField({ value, onChange, label = 'Mobile number', optional, hint, autoFocus, autoComplete }: { value: string; onChange: (v: string) => void; label?: string; optional?: boolean; hint?: string; autoFocus?: boolean; autoComplete?: string }) {
  const [left, setLeft] = useState(false), problem = mobileOk(value, optional) ? null : mobileProblem(value);
  return (
    <Field label={label} hint={hint} error={problem && (left || value.length >= 10 || /^[1-5]/.test(value)) ? problem : undefined}>
      <Input type="tel" inputMode="numeric" autoComplete={autoComplete ?? 'off'} autoFocus={autoFocus} maxLength={20} value={value} onChange={e => onChange(typed(e.target.value))} onBlur={() => setLeft(true)} /></Field>);
}
