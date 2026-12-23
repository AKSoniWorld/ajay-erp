import { UPI_ID_REGEX } from '@ajay/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTimeIST } from '@/lib/format';
import type { Branch } from '@/lib/hooks';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';

/** The UPI ID behind the payment QR of each branch. The admin sets it for any branch, an owner for his own. */
export function UpiPage() {
  const role = useAuth(s => s.user!.role), qc = useQueryClient(), [editing, setEditing] = useState<Branch | null>(null);
  const list = useQuery({ queryKey: ['branches'], queryFn: () => api<Branch[]>('/branches') });
  if (role === 'STAFF') return <div className="p-6 text-sm text-muted">Only the admin and the branch owner can see this page.</div>;
  return (
    <div className="mx-auto max-w-3xl p-6">
      <h1 className="font-display text-2xl">UPI ID for the QR</h1>
      <p className="mt-1 text-sm text-muted">On a bill paid by UPI, the till and the phone app show a QR with this ID and the exact amount. Sales staff cannot change it, and every change is in the audit trail.</p>
      {list.isError && <p className="mt-4 text-sm text-danger" role="alert">{(list.error as Error).message}</p>}
      <ul className="mt-4 divide-y divide-line rounded-lg border border-line bg-paper">{(list.data ?? []).map(b => (
        <li key={b._id} className="flex items-center justify-between gap-3 p-4 text-sm"><div><div className="font-medium">{b.name}</div><div className={b.upi ? '' : 'text-warn'}>{b.upi ? `${b.upi.id}${b.upi.name ? ` (${b.upi.name})` : ''}` : 'Not set, so no QR is shown'}</div>
          {b.upi?.setAt && <div className="text-xs text-muted">changed {dateTimeIST(b.upi.setAt)}</div>}</div><Button onClick={() => setEditing(b)}>{b.upi ? 'Change' : 'Set'}</Button></li>))}</ul>
      {editing && <UpiForm branch={editing} onClose={() => setEditing(null)} onSaved={() => { qc.invalidateQueries({ queryKey: ['branches'] }); setEditing(null); }} />}
    </div>);
}

function UpiForm({ branch, onClose, onSaved }: { branch: Branch; onClose: () => void; onSaved: () => void }) {
  const [id, setId] = useState(branch.upi?.id ?? ''), [name, setName] = useState(branch.upi?.name ?? ''), text = id.trim(), bad = text !== '' && !UPI_ID_REGEX.test(text);
  const save = useMutation({ mutationFn: () => api(`/branches/${branch._id}/upi`, { method: 'PUT', body: { id: text || null, ...(name.trim() && { name: name.trim() }) } }), onSuccess: onSaved });
  return (
    <Modal title={`UPI ID: ${branch.name}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); save.mutate(); }}>
        <Field label="UPI ID" hint="As your bank or UPI app shows it. Leave empty to remove it." error={bad ? 'A UPI ID looks like shopname@bank' : undefined}><Input autoFocus value={id} onChange={e => setId(e.target.value)} placeholder="shopname@bank" /></Field>
        <Field label="Name the customer sees (optional)"><Input maxLength={60} value={name} onChange={e => setName(e.target.value)} placeholder="Ajay Jewellers" /></Field>
        <p className="text-xs text-muted">Pay ₹1 to the new QR yourself once, to be sure that the money reaches your account.</p>
        {save.error && <p className="text-sm text-danger" role="alert">{(save.error as Error).message}</p>}
        <Button type="submit" variant="primary" className="w-full" busy={save.isPending} disabled={bad}>Save</Button>
      </form>
    </Modal>);
}
