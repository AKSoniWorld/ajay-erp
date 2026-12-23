import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { dateTimeIST } from '@/lib/format';
import { useBranches } from '@/lib/hooks';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';

export const HUID_RE = /^[A-Za-z0-9]{6}$/;
const STATUS: Record<string, string> = { IN_STOCK: 'In stock', IN_TRANSIT: 'On its way to another branch', SOLD: 'Sold', VOID: 'Void' };

/** Text with HUIDs separated by space, comma or new line → the HUIDs, and what is not one. */
export function readHuids(text: string) {
  const list = text.split(/[\s,;]+/).map(s => s.trim().toUpperCase()).filter(Boolean);
  return { list, bad: list.filter(h => !HUID_RE.test(h)), twice: list.filter((h, n) => list.indexOf(h) !== n) };
}
/** Where HUID numbers are typed or scanned. */
export function HuidText({ value, onChange, label = 'HUID numbers', hint = 'One 6-character number per piece. Separate them with space, comma or new line.' }: { value: string; onChange: (v: string) => void; label?: string; hint?: string }) {
  const { bad, twice } = readHuids(value);
  return <Field label={label} hint={hint} error={bad.length ? `Not a valid HUID (6 letters/digits): ${bad.join(', ')}` : twice.length ? `Entered twice: ${twice.join(', ')}` : undefined}>
    <textarea className="w-full rounded border border-line bg-surface px-3 py-2 text-sm uppercase" rows={2} value={value} onChange={e => onChange(e.target.value)} placeholder="AB12CD  XY99ZZ" /></Field>;
}

/** HUIDs of one product: see them, add new ones (one per piece in stock), void a wrong one. */
export function HuidDialog({ product, branchId, canWrite, onClose }: { product: { _id: string; name: string; sku: string }; branchId: string; canWrite: boolean; onClose: () => void }) {
  return (
    <Modal title={`HUID — ${product.name}`} onClose={onClose}>
      <p className="text-sm text-muted">{product.sku}. One 6-character HUID per hallmarked piece. You can add only as many as you have pieces in stock. If a piece came from another branch and its HUID is still recorded there, type it here to bring it over.</p>
      <HuidPanel product={product} branchId={branchId} canWrite={canWrite} />
    </Modal>);
}
export function HuidPanel({ product, branchId, canWrite }: { product: { _id: string }; branchId: string; canWrite: boolean }) {
  const qc = useQueryClient(), [text, setText] = useState('');
  const q = useQuery({ queryKey: ['huid', product._id], queryFn: () => api<any>('/huid', { query: { productId: product._id, limit: 100 } }) });
  const { data: branches } = useBranches(), where = (id: string) => (branches && branches.length > 1 ? branches.find(b => b._id === id)?.name ?? 'another branch' : '');
  const { list, bad, twice } = readHuids(text);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['huid'] }); setText(''); };
  const add = useMutation({ mutationFn: () => api('/huid', { body: { productId: product._id, branchId, huids: list } }), onSuccess: refresh });
  const voidH = useMutation({ mutationFn: (id: string) => api(`/huid/${id}/void`, { body: { reason: 'Entered by mistake' } }), onSuccess: refresh });
  return (
    <div className="space-y-3">
      {canWrite && <>
        <HuidText label="Add HUID numbers" value={text} onChange={setText} />
        {add.error && <p className="text-sm text-danger" role="alert">{(add.error as Error).message}</p>}
        <Button type="button" variant="primary" busy={add.isPending} disabled={list.length === 0 || bad.length > 0 || twice.length > 0} onClick={() => add.mutate()}>Add {list.length || ''} HUID{list.length === 1 ? '' : 's'}</Button></>}
      <ul className="max-h-64 divide-y divide-line overflow-auto rounded border border-line text-sm">{(q.data?.items ?? []).map((h: any) => (
        <li key={h._id} className="flex items-center justify-between gap-3 p-2"><span className="num font-medium">{h.huid}</span>
          <span className="flex items-center gap-3 text-xs text-muted">{h.status === 'SOLD' ? <>Sold{h.invoiceId && <Link className="underline" to={`/invoices/${h.invoiceId}`}>{h.invoiceNumber}</Link>}</> : <>{STATUS[h.status]}{h.status === 'IN_STOCK' && where(h.branchId) && ` · ${where(h.branchId)}`}</>}
            {canWrite && h.status === 'IN_STOCK' && <button type="button" className="underline" onClick={() => voidH.mutate(h._id)}>Void</button>}</span></li>))}
        {q.data && q.data.items.length === 0 && <li className="p-4 text-center text-muted">No HUIDs recorded yet.</li>}</ul>
    </div>);
}

/** Type a HUID, see where that piece is. */
export function HuidLookup({ onClose }: { onClose: () => void }) {
  const [v, setV] = useState(''), [go, setGo] = useState('');
  const q = useQuery({ queryKey: ['huid-lookup', go], enabled: HUID_RE.test(go), retry: false, queryFn: () => api<any>(`/huid/lookup/${go}`) });
  const h = q.data;
  return (
    <Modal title="Find a HUID" onClose={onClose}>
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); setGo(v.trim().toUpperCase()); }}><Input autoFocus value={v} onChange={e => setV(e.target.value)} placeholder="6-character HUID" maxLength={6} className="uppercase" /><Button type="submit" variant="primary" disabled={!HUID_RE.test(v)}>Find</Button></form>
      {q.isError && <p className="text-sm text-danger" role="alert">{(q.error as Error).message}</p>}
      {h && <div className="space-y-1 text-sm"><div><b className="num">{h.huid}</b> — {STATUS[h.status]}</div><div>{h.product?.name} <span className="text-muted">({h.product?.sku})</span></div>
        {h.invoiceId && <div>Sold on <Link className="underline" to={`/invoices/${h.invoiceId}`}>{h.invoiceNumber}</Link>{h.soldAt && ` · ${dateTimeIST(h.soldAt)}`}</div>}
        <ul className="mt-2 space-y-1 text-xs text-muted">{h.events.map((e: any, i: number) => <li key={i}>{dateTimeIST(e.at)} · {e.type.toLowerCase().replace(/_/g, ' ')}{e.ref ? ` ${e.ref}` : ''}</li>)}</ul></div>}
    </Modal>);
}

/** The HUIDs of an item whose pieces are at this branch now. */
export async function huidsAt(productId: string, branchId: string): Promise<string[]> {
  const out: string[] = [];
  for (let page = 1; page <= 20; page++) {
    const r = await api<{ items: { huid: string }[]; total: number }>('/huid', { query: { productId, branchId, status: 'IN_STOCK', limit: 100, page } });
    out.push(...r.items.map(h => h.huid));
    if (!r.items.length || out.length >= r.total) break;
  }
  return out;
}

/** On the bill: choose which HUIDs go with the pieces being sold. */
export function HuidPicker({ productId, branchId, qty, required, value, onChange, offline }: { productId: string; branchId: string; qty: number; required: boolean; value: string[]; onChange: (v: string[]) => void; offline?: boolean }) {
  const q = useQuery({ queryKey: ['huid', productId, 'in-stock', branchId], enabled: !offline, queryFn: () => huidsAt(productId, branchId) });
  const avail: string[] = q.data ?? [], [typed, setTyped] = useState('');
  useEffect(() => { if (value.length > qty) onChange(value.slice(0, qty)); }, [qty]);   // fewer pieces → fewer HUIDs
  if (!required && avail.length === 0 && value.length === 0) return null;
  const toggle = (h: string) => onChange(value.includes(h) ? value.filter(x => x !== h) : value.length < qty ? [...value, h] : value);
  const addTyped = () => { const h = typed.trim().toUpperCase(); if (HUID_RE.test(h) && !value.includes(h) && value.length < qty) onChange([...value, h]); setTyped(''); };
  const ok = value.length === qty;
  return (
    <div className="rounded border border-line p-2 text-xs">
      <div className={`font-medium ${required && !ok ? 'text-danger' : ''}`}>HUID {required ? `(compulsory — ${value.length} of ${qty})` : `(optional — ${value.length} of ${qty})`}</div>
      {offline && <p className="mt-1 text-warn">HUID items can only be billed while connected.</p>}
      <div className="mt-1 flex flex-wrap gap-1">{avail.map(h => <button key={h} type="button" aria-pressed={value.includes(h)} onClick={() => toggle(h)} className={`num rounded border px-1.5 py-0.5 ${value.includes(h) ? 'border-gold bg-gold-wash text-gold-deep' : 'border-line'}`}>{h}</button>)}</div>
      <div className="mt-1 flex gap-1"><input aria-label="Type or scan a HUID" className="num w-24 rounded border border-line bg-surface px-1.5 py-0.5 uppercase" maxLength={6} value={typed} onChange={e => setTyped(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTyped(); } }} placeholder="type / scan" />
        <button type="button" className="underline" onClick={addTyped}>Add</button></div>
      {value.filter(h => !avail.includes(h)).length > 0 && <div className="mt-1 text-muted">Typed: {value.filter(h => !avail.includes(h)).join(', ')}</div>}
    </div>);
}
