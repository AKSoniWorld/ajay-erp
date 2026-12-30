import { hasPermission } from '@ajay/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatINR, todayIST } from '@/lib/format';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { CustomerPicker } from '@/features/pos/CustomerPicker';
import type { CustomerLite } from '@/features/pos/types';

const KIND: Record<string, string> = { BIRTHDAY: 'Birthday', ANNIVERSARY: 'Anniversary', DAIRY_DUE: 'Dairy', DUE_PAYMENT: 'Payment due', LOAN_DUE: 'Loan', KARIGAR_JOB: 'Karigar', ORDER: 'Custom order', CUSTOM: 'Note' };

/** What needs attention in the next days. Items disappear by themselves once the thing is dealt with. */
export function RemindersPage() {
  const role = useAuth(s => s.user!.role), qc = useQueryClient(), canSend = hasPermission(role, 'message.send');
  const [days, setDays] = useState(7), [kind, setKind] = useState(''), [adding, setAdding] = useState(false), [note, setNote] = useState<string>('');
  const q = useQuery({ queryKey: ['reminders', days], queryFn: () => api<any>('/reminders', { query: { days } }) });
  const send = useMutation({
    mutationFn: (i: any) => api<any>('/reminders/send', { body: { kind: i.kind, customerId: i.customerId, ...(i.ref?.schemeId && { schemeId: i.ref.schemeId }), ...(i.ref?.loanId && { loanId: i.ref.loanId }) } }),
    onSuccess: (m: any) => { setNote(m?.status === 'SENT' ? 'Message sent.' : m?.status === 'SKIPPED' ? `Not sent: ${m.error}` : 'Message saved — it will go out when the SMS gateway is available.'); qc.invalidateQueries({ queryKey: ['messages'] }); },
    onError: (e: Error) => setNote(e.message),
  });
  const done = useMutation({ mutationFn: (id: string) => api(`/reminders/${id}/done`, { body: {} }), onSuccess: () => qc.invalidateQueries({ queryKey: ['reminders'] }) });
  const items: any[] = (q.data?.items ?? []).filter((i: any) => !kind || i.kind === kind);
  return (
    <div className="mx-auto max-w-4xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="font-display text-2xl">Reminders</h1><p className="text-sm text-muted">Birthdays, anniversaries, scheme instalments, dues, loans, karigar jobs and custom orders — and your own notes.</p></div>
        <Button variant="primary" onClick={() => setAdding(true)}>Add a note</Button></div>
      <div className="mt-4 flex flex-wrap gap-3 text-sm text-muted">
        <label>Look ahead<select className={`${inputCls} ml-2`} value={days} onChange={e => setDays(Number(e.target.value))}>{[0, 3, 7, 15, 30].map(d => <option key={d} value={d}>{d === 0 ? 'Today only' : `${d} days`}</option>)}</select></label>
        <label>Show<select className={`${inputCls} ml-2`} value={kind} onChange={e => setKind(e.target.value)}><option value="">Everything</option>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      {note && <p className="mt-3 rounded border border-line bg-paper px-3 py-2 text-sm" role="status">{note}</p>}
      <ul className="mt-4 divide-y divide-line rounded-lg border border-line bg-paper">
        {items.map(i => (
          <li key={i.key} className="flex flex-wrap items-start justify-between gap-3 p-4">
            <div><div className="flex items-center gap-2 text-sm"><span className="rounded bg-gold-wash px-1.5 py-0.5 text-xs font-medium text-gold-deep">{KIND[i.kind]}</span>
              {i.customerId && <Link className="font-medium underline" to={`/customers/${i.customerId}`}>{i.customerName ?? 'Customer'}</Link>}{i.mobile && <span className="text-muted">{i.mobile}</span>}</div>
              <div className="mt-1">{i.title}{i.amountPaise ? ` — ${formatINR(i.amountPaise)}` : ''}</div>
              <div className={`text-xs ${i.overdue ? 'text-danger' : 'text-muted'}`}>{i.daysAway === 0 ? 'Today' : i.daysAway < 0 ? `${-i.daysAway} day${i.daysAway === -1 ? '' : 's'} ago` : `In ${i.daysAway} day${i.daysAway === 1 ? '' : 's'}`} · {i.dueDate}</div></div>
            <div className="flex gap-2">{canSend && i.canMessage && i.kind !== 'CUSTOM' && <Button onClick={() => send.mutate(i)} busy={send.isPending && send.variables?.key === i.key}>Send SMS</Button>}
              {i.kind === 'ORDER' && <Link className="rounded border border-line bg-paper px-4 py-2 text-sm hover:border-gold" to={`/orders?open=${i.ref.orderId}`}>Open the order</Link>}
              {i.kind === 'CUSTOM' && <Button onClick={() => done.mutate(i.ref.reminderId)}>Done</Button>}</div>
          </li>))}
        {q.data && items.length === 0 && <li className="p-8 text-center text-muted">Nothing needs attention. 🎉</li>}
      </ul>
      {adding && <AddNote onClose={() => setAdding(false)} onDone={() => { setAdding(false); qc.invalidateQueries({ queryKey: ['reminders'] }); }} />}
    </div>);
}

function AddNote({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState(''), [due, setDue] = useState(todayIST()), [detail, setDetail] = useState(''), [cust, setCust] = useState<CustomerLite | null>(null);
  const m = useMutation({ mutationFn: () => api('/reminders', { body: { title: title.trim(), dueDate: due, ...(detail && { note: detail }), ...(cust && { customerId: cust._id }) } }), onSuccess: onDone });
  return (
    <Modal title="Add a reminder" onClose={onClose}>
      <Field label="What to remember"><Input autoFocus value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Call about the necklace order" /></Field>
      <Field label="On"><Input type="date" value={due} onChange={e => setDue(e.target.value)} /></Field>
      <Field label="Customer (optional)"><CustomerPicker value={cust} onChange={setCust} /></Field>
      <Field label="Detail (optional)"><Input value={detail} onChange={e => setDetail(e.target.value)} /></Field>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={title.trim().length < 2} onClick={() => m.mutate()}>Save reminder</Button>
    </Modal>);
}
