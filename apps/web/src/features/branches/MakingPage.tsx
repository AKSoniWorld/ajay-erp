import { type Making, makingInWords, type MakingType, METAL_LABEL, type Metal, METALS, type StandardMaking } from '@ajay/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTimeIST } from '@/lib/format';
import type { Branch } from '@/lib/hooks';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';

const same = (a?: Making | null, b?: Making | null) => a?.makingType === b?.makingType && a?.makingValue === b?.makingValue;

/** One making charge for all items without one of their own, per branch. The admin sets it for any branch or all of them, an owner for his own branches. */
export function MakingPage() {
  const role = useAuth(s => s.user!.role), qc = useQueryClient(), [editing, setEditing] = useState<Branch | 'all' | null>(null);
  const list = useQuery({ queryKey: ['branches'], queryFn: () => api<Branch[]>('/branches') }), none = useQuery({ queryKey: ['no-making'], queryFn: () => api<{ products: number }>('/products/standard-making'), enabled: role !== 'STAFF' });
  const use = useMutation({ mutationFn: () => api('/products/standard-making', { method: 'POST' }), onSuccess: () => { for (const k of ['no-making', 'products', 'product']) qc.invalidateQueries({ queryKey: [k] }); } });
  if (role === 'STAFF') return <div className="p-6 text-sm text-muted">Only the admin and the branch owner can see this page.</div>;
  const branches = list.data ?? [], done = () => { qc.invalidateQueries({ queryKey: ['branches'] }); setEditing(null); }, n = none.data?.products ?? 0;
  return (
    <div className="mx-auto max-w-3xl p-6">
      <div className="flex items-center justify-between gap-3"><h1 className="font-display text-2xl">Making charge</h1>
        {role === 'ADMIN' && branches.length > 1 && <Button onClick={() => setEditing('all')}>Set for all branches</Button>}</div>
      <p className="mt-1 text-sm text-muted">The standard making charge counts for every product where <b>Custom making charge</b> is not ticked. A change counts for new bills at once. Finished bills never change.</p>
      {list.isError && <p className="mt-4 text-sm text-danger" role="alert">{(list.error as Error).message}</p>}
      <ul className="mt-4 divide-y divide-line rounded-lg border border-line bg-paper">{branches.map(b => (
        <li key={b._id} className="flex items-center justify-between gap-3 p-4 text-sm"><div><div className="font-medium">{b.name}</div>
          {METALS.map(m => <div key={m} className={b.standardMaking?.[m] || m === 'DIAMOND' ? 'text-muted' : 'text-warn'}>{METAL_LABEL[m]}: {makingInWords(b.standardMaking?.[m])}</div>)}
          {b.standardMaking?.setAt && <div className="text-xs text-muted">changed {dateTimeIST(b.standardMaking.setAt)}</div>}</div><Button onClick={() => setEditing(b)}>Change</Button></li>))}</ul>
      {(n > 0 || use.isSuccess) && <div className="mt-4 rounded-lg border border-line bg-paper p-4 text-sm">
        {n > 0 ? <><p>{n === 1 ? '1 gold or silver product has' : `${n} gold and silver products have`} no making charge at all and {n === 1 ? 'is' : 'are'} billed without one.</p>
          <Button className="mt-2" busy={use.isPending} onClick={() => use.mutate()}>Use the standard making charge for {n === 1 ? 'it' : 'them'}</Button></> : <p className="text-ok" role="status">Done. Every gold and silver product has a making charge of its own or the standard one.</p>}
        {use.error && <p className="mt-2 text-danger" role="alert">{(use.error as Error).message}</p>}</div>}
      {editing && <MakingForm branch={editing === 'all' ? null : editing} onClose={() => setEditing(null)} onSaved={done} />}
    </div>);
}

interface Row { type: MakingType; text: string }
const rowOf = (m?: Making | null): Row => ({ type: m?.makingType ?? 'PER_GRAM', text: m ? String(m.makingValue / 100) : '' });
const read = (r: Row): Making | null => (r.text.trim() === '' ? null : { makingType: r.type, makingValue: Math.round(Number(r.text) * 100) });
const bad = (r: Row) => { const n = Number(r.text); return !(n >= 0) ? 'Not a valid number' : r.type === 'PERCENT' && n > 100 ? 'At most 100%' : undefined; };

function MakingForm({ branch, onClose, onSaved }: { branch: Branch | null; onClose: () => void; onSaved: () => void }) {
  const s = branch?.standardMaking, [rows, setRows] = useState<Record<Metal, Row>>({ GOLD: rowOf(s?.GOLD), SILVER: rowOf(s?.SILVER), DIAMOND: rowOf(s?.DIAMOND) });
  const [one, setOne] = useState(!!s?.GOLD && same(s.GOLD, s.SILVER) && same(s.GOLD, s.DIAMOND)), shown: Metal[] = one ? ['GOLD'] : [...METALS];
  const set = (m: Metal, r: Partial<Row>) => setRows(x => ({ ...x, [m]: { ...x[m], ...r } })), wrong = shown.some(m => bad(rows[m]));
  const body: StandardMaking = wrong ? {} : one ? { GOLD: read(rows.GOLD), SILVER: read(rows.GOLD), DIAMOND: read(rows.GOLD) } : { GOLD: read(rows.GOLD), SILVER: read(rows.SILVER), DIAMOND: read(rows.DIAMOND) };
  const save = useMutation({ mutationFn: () => api(branch ? `/branches/${branch._id}/standard-making` : '/branches/standard-making', { method: 'PUT', body }), onSuccess: onSaved });
  return (
    <Modal title={branch ? `Making charge: ${branch.name}` : 'Making charge: all branches'} onClose={onClose}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); if (!wrong) save.mutate(); }}>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={one} onChange={e => setOne(e.target.checked)} />One charge for all metals</label>
        {one && rows.GOLD.type !== 'PERCENT' && <p className="text-sm text-warn">The same amount in rupees seldom suits gold and silver. A percentage does.</p>}
        {shown.map(m => (
          <div key={m} className="grid grid-cols-2 gap-3">
            <Field label={one ? 'All items' : METAL_LABEL[m]}><select className={inputCls} value={rows[m].type} onChange={e => set(m, { type: e.target.value as MakingType })}><option value="PER_GRAM">₹ per gram</option><option value="PERCENT">% of the metal value</option><option value="FLAT">₹ per piece</option></select></Field>
            <Field label={rows[m].type === 'PERCENT' ? 'Percent' : 'Rupees'} error={bad(rows[m])}><Input aria-label={`Making charge for ${one ? 'all items' : METAL_LABEL[m]}`} inputMode="decimal" value={rows[m].text} onChange={e => set(m, { text: e.target.value })} placeholder="empty = none" /></Field>
          </div>))}
        {!branch && <p className="text-xs text-muted">This replaces the present one of every branch. A branch owner can change his own afterwards.</p>}
        {save.error && <p className="text-sm text-danger" role="alert">{(save.error as Error).message}</p>}
        <Button type="submit" variant="primary" className="w-full" busy={save.isPending} disabled={wrong}>Save</Button>
      </form>
    </Modal>);
}
