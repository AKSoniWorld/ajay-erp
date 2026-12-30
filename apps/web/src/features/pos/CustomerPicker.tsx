import { PAN_REGEX, cleanMobile, cleanTaxId, gstinProblem, mobileProblem } from '@ajay/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { forwardRef, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { MobileField, mobileOk } from '@/components/ui/MobileField';
import { KeyHint } from '@/components/ui/Status';
import { localCustomers } from '@/offline/local';
import type { CustomerLite } from './types';

/** Finds a customer by name or mobile number, or adds a new one. A number may be pasted with +91, 0 or spaces. */
export const CustomerPicker = forwardRef<HTMLInputElement, { value: CustomerLite | null; onChange: (c: CustomerLite | null) => void; offline?: boolean }>(({ value, onChange, offline }, ref) => {
  const [q, setQ] = useState(''), [debounced, setDebounced] = useState(''), [adding, setAdding] = useState(false), [name, setName] = useState(''), [mobile, setMobile] = useState(''), [address, setAddress] = useState(''), [pan, setPan] = useState(''), [gstin, setGstin] = useState('');
  const panText = pan.replace(/\s/g, '').toUpperCase(), panBad = panText !== '' && !PAN_REGEX.test(panText), gstText = cleanTaxId(gstin), gstBad = gstText ? gstinProblem(gstText, panBad ? null : panText) : null;
  const taxIds = { ...(panText && { pan: panText }), ...(gstText && { gstin: gstText }) };
  const digits = cleanMobile(q), number = /^\d{3,}$/.test(digits) ? digits : '', text = number || q.trim();         // what is searched: a number without +91, or a name
  useEffect(() => { const t = setTimeout(() => setDebounced(text), 200); return () => clearTimeout(t); }, [text]);
  const found = useQuery({ queryKey: ['customers', debounced, !!offline], queryFn: () => (offline ? localCustomers(debounced).then(items => ({ items })) : api<{ items: CustomerLite[] }>('/customers', { query: { q: debounced, limit: 6 } })), enabled: debounced.length >= 3 });
  const create = useMutation({
    networkMode: 'always',                                  // the default waits for a connection
    mutationFn: async (): Promise<CustomerLite> => (offline ? { _id: `new:${mobile}`, name, mobile, ...taxIds, isNew: true } : api<CustomerLite>('/customers', { body: { name, mobile, ...(address.trim() && { address: address.trim() }), ...taxIds } })),
    onSuccess: c => { onChange(c); setAdding(false); setQ(''); setName(''); setMobile(''); setAddress(''); setPan(''); setGstin(''); },
  });
  const startNew = () => { create.reset(); setName(number ? '' : q.trim()); setMobile(number); setAdding(true); }, numberBad = number ? mobileProblem(number) : null;

  if (value) return (
    <div className="flex items-center justify-between rounded border border-line bg-paper px-3 py-2">
      <div><div className="font-medium">{value.name}</div><div className="text-xs text-muted">{value.mobile}</div></div>
      <Button variant="ghost" onClick={() => onChange(null)}>Change</Button>
    </div>);

  return (
    <div>
      <label className="mb-1 flex items-center justify-between text-sm font-medium">Customer <KeyHint k="F3" /></label>
      <Input ref={ref} value={q} onChange={e => setQ(e.target.value)} placeholder="Mobile number or name" aria-label="Customer" />
      <ul className="mt-2 space-y-1">
        {found.data?.items.map(c => (
          <li key={c._id}><button type="button" onClick={() => onChange(c)} className="flex w-full justify-between rounded border border-line bg-paper px-3 py-2 text-left hover:border-gold">
            <span>{c.name}</span><span className="text-sm text-muted">{c.mobile}</span></button></li>))}
      </ul>
      {debounced.length >= 3 && found.data?.items.length === 0 && !adding && (
        <div className="mt-2 text-sm text-muted">No customer found. {numberBad ? <span className="text-warn">{numberBad}.</span> : <button type="button" className="text-gold-deep underline" onClick={startNew}>Add {number || `“${q.trim()}”`} as a new customer</button>}</div>)}
      {!adding && !(debounced.length >= 3 && found.data?.items.length === 0) && <button type="button" className="mt-2 text-sm text-gold-deep underline" onClick={startNew}>+ New customer</button>}
      {adding && (
        <form className="mt-2 space-y-2 rounded border border-line p-3" onSubmit={e => { e.preventDefault(); e.stopPropagation(); create.mutate(); }}>
          <Input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="Customer name" aria-label="New customer name" />
          <MobileField value={mobile} onChange={setMobile} />
          {!offline && <Input value={address} maxLength={300} onChange={e => setAddress(e.target.value)} placeholder="Address (optional)" aria-label="Address (optional)" />}
          <Input value={pan} maxLength={10} onChange={e => setPan(e.target.value.toUpperCase())} placeholder="PAN (optional)" aria-label="PAN (optional)" />
          {panBad && <p className="text-sm text-danger">A PAN looks like ABCDE1234F.</p>}
          <Input value={gstin} maxLength={18} onChange={e => setGstin(e.target.value.toUpperCase())} placeholder="GSTIN of a business (optional)" aria-label="GSTIN (optional)" />
          {gstBad && <p className="text-sm text-danger">{gstBad}</p>}
          {create.error && <p className="text-sm text-danger">{(create.error as Error).message}</p>}
          <div className="flex gap-2"><Button type="submit" variant="primary" busy={create.isPending} disabled={name.trim().length < 2 || !mobileOk(mobile) || panBad || !!gstBad}>Save customer</Button><Button type="button" onClick={() => setAdding(false)}>Cancel</Button></div>
        </form>)}
    </div>);
});

CustomerPicker.displayName = 'CustomerPicker';
