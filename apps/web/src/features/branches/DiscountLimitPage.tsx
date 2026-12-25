import type { StaffDiscountLimit } from '@ajay/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTimeIST, formatINR, rupeesToPaise } from '@/lib/format';
import type { Branch } from '@/lib/hooks';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';

type Limit = StaffDiscountLimit & { setAt?: string };
const isSet = (v: number | null | undefined): v is number => typeof v === 'number';
export function limitText(l?: Limit | null) {
  const parts = [isSet(l?.maxPct) && `${l!.maxPct}% of the bill`, isSet(l?.maxPaise) && formatINR(l!.maxPaise!, { decimals: false })].filter(Boolean);
  if (l?.maxPct === 0 || l?.maxPaise === 0) return 'No discount by staff';
  return parts.length === 2 ? `Up to ${parts[0]} or ${parts[1]}, whichever is lower` : parts.length ? `Up to ${parts[0]}` : 'No limit';
}

/** The most sales staff may take off a bill, per branch. The admin sets it for any branch or all of them, an owner for his own branches. */
export function DiscountLimitPage() {
  const role = useAuth(s => s.user!.role), qc = useQueryClient(), [editing, setEditing] = useState<Branch | 'all' | null>(null);
  const list = useQuery({ queryKey: ['branches'], queryFn: () => api<Branch[]>('/branches') });
  if (role === 'STAFF') return <div className="p-6 text-sm text-muted">Only the admin and the branch owner can see this page.</div>;
  const branches = list.data ?? [], done = () => { qc.invalidateQueries({ queryKey: ['branches'] }); setEditing(null); };
  return (
    <div className="mx-auto max-w-3xl p-6">
      <div className="flex items-center justify-between gap-3"><h1 className="font-display text-2xl">Staff discount limit</h1>
        {role === 'ADMIN' && branches.length > 1 && <Button onClick={() => setEditing('all')}>Set for all branches</Button>}</div>
      <p className="mt-1 text-sm text-muted">The most that sales staff can take off one bill. A making charge set lower than the item's own counts as discount too. The owner and the admin have no limit.</p>
      {list.isError && <p className="mt-4 text-sm text-danger" role="alert">{(list.error as Error).message}</p>}
      <ul className="mt-4 divide-y divide-line rounded-lg border border-line bg-paper">{branches.map(b => {
        const l = b.staffDiscount as Limit | undefined;
        return (
          <li key={b._id} className="flex items-center justify-between gap-3 p-4 text-sm"><div><div className="font-medium">{b.name}</div><div className={limitText(l) === 'No limit' ? 'text-warn' : 'text-muted'}>{limitText(l)}</div>
            {l?.setAt && <div className="text-xs text-muted">changed {dateTimeIST(l.setAt)}</div>}</div><Button onClick={() => setEditing(b)}>Change</Button></li>);
      })}</ul>
      {editing && <LimitForm branch={editing === 'all' ? null : editing} onClose={() => setEditing(null)} onSaved={done} />}
    </div>);
}

function LimitForm({ branch, onClose, onSaved }: { branch: Branch | null; onClose: () => void; onSaved: () => void }) {
  const l = branch?.staffDiscount, [pct, setPct] = useState(isSet(l?.maxPct) ? String(l!.maxPct) : ''), [rs, setRs] = useState(isSet(l?.maxPaise) ? String(l!.maxPaise! / 100) : '');
  const read = (t: string) => (t.trim() === '' ? null : Number(t)), p = read(pct), r = read(rs);
  const pctBad = p !== null && !(p >= 0 && p <= 100), rsBad = r !== null && !(r >= 0);
  const limit: StaffDiscountLimit = { maxPct: p === null ? null : Math.round(p * 100) / 100, maxPaise: r === null ? null : rupeesToPaise(r) };
  const save = useMutation({ mutationFn: () => api(branch ? `/branches/${branch._id}/staff-discount` : '/branches/staff-discount', { method: 'PUT', body: limit }), onSuccess: onSaved });
  return (
    <Modal title={branch ? `Staff discount: ${branch.name}` : 'Staff discount: all branches'} onClose={onClose}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); save.mutate(); }}>
        <Field label="Percent of the bill" hint="Of the full price with GST. Leave empty for no percent limit." error={pctBad ? 'Between 0 and 100' : undefined}><Input autoFocus inputMode="decimal" value={pct} onChange={e => setPct(e.target.value)} placeholder="e.g. 5" /></Field>
        <Field label="Amount (₹)" hint="Leave empty for no amount limit. If both are filled, the lower one counts." error={rsBad ? 'Not a valid amount' : undefined}><Input inputMode="decimal" value={rs} onChange={e => setRs(e.target.value)} placeholder="e.g. 2000" /></Field>
        {!pctBad && !rsBad && <p className="text-sm">Staff: <b>{limitText(limit)}</b></p>}
        <p className="text-xs text-muted">Write 0 to allow no discount at all. {branch ? '' : "This replaces every branch's present limit. A branch owner can change his own afterwards."}</p>
        {save.error && <p className="text-sm text-danger" role="alert">{(save.error as Error).message}</p>}
        <Button type="submit" variant="primary" className="w-full" busy={save.isPending} disabled={pctBad || rsBad}>Save</Button>
      </form>
    </Modal>);
}
