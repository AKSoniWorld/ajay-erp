import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';

export interface Vendor { _id: string; name: string; mobile?: string; active?: boolean }
/** All suppliers, by name. The server gives them 100 at a time. */
export const useVendors = (enabled = true) => useQuery({ queryKey: ['suppliers', 'all'], enabled, staleTime: 60_000, queryFn: async () => {
  const out: Vendor[] = [];
  for (let page = 1; page <= 20; page++) { const r = await api<{ items: Vendor[]; total: number }>('/suppliers', { query: { limit: 100, page } }); out.push(...r.items); if (!r.items.length || out.length >= r.total) break; }
  return out;
} });
export const vendorLabel = (v: Vendor) => `${v.name}${v.mobile ? ` · ${v.mobile}` : ''}`;

/** The vendor behind a product: chosen from the suppliers, or added here with name and mobile. */
export function VendorField({ value, onChange, disabled, label = 'Vendor / supplier (optional)', hint, none = 'None' }: { value: string; onChange: (id: string) => void; disabled?: boolean; label?: string; hint?: string; none?: string }) {
  const qc = useQueryClient(), vendors = useVendors(), [adding, setAdding] = useState(false), [name, setName] = useState(''), [mobile, setMobile] = useState('');
  const badMobile = mobile !== '' && !/^[6-9]\d{9}$/.test(mobile);
  const add = useMutation({
    mutationFn: () => api<Vendor>('/suppliers', { body: { name: name.trim(), ...(mobile && { mobile }) } }),
    onSuccess: async v => { await qc.invalidateQueries({ queryKey: ['suppliers'] }); onChange(v._id); setAdding(false); setName(''); setMobile(''); },
  });
  return (
    <div>
      <Field label={label} hint={hint}>
        <select disabled={disabled} className={inputCls} value={value} onChange={e => onChange(e.target.value)}>
          <option value="">{none}</option>
          {(vendors.data ?? []).filter(v => v.active !== false || v._id === value).map(v => <option key={v._id} value={v._id}>{vendorLabel(v)}</option>)}</select></Field>
      {vendors.isError && <p className="mt-1 text-sm text-danger" role="alert">Could not load the vendors: {(vendors.error as Error).message}</p>}
      {!disabled && <button type="button" className="mt-2 text-sm text-gold-deep underline" onClick={() => setAdding(v => !v)}>+ Add new vendor</button>}
      {adding && (
        <div className="mt-2 space-y-3 rounded-lg border border-line p-3">
          <Field label="Name of the vendor"><Input value={name} onChange={e => setName(e.target.value)} /></Field>
          <Field label="Mobile (optional)" error={badMobile ? 'Enter a 10-digit mobile number' : undefined}><Input inputMode="numeric" maxLength={10} value={mobile} onChange={e => setMobile(e.target.value.replace(/\D/g, ''))} /></Field>
          {add.error && <p className="text-sm text-danger" role="alert">{(add.error as Error).message}</p>}
          <Button type="button" disabled={name.trim().length < 2 || badMobile} busy={add.isPending} onClick={() => add.mutate()}>Save vendor</Button>
          <p className="text-xs text-muted">Address and GSTIN can be added later under Suppliers &amp; purchases.</p>
        </div>)}
    </div>);
}
