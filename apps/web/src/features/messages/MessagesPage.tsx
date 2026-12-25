import { hasPermission } from '@ajay/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTimeIST } from '@/lib/format';
import { Button } from '@/components/ui/Button';
import { inputCls } from '@/components/ui/Field';

const KIND: Record<string, string> = { BIRTHDAY: 'Birthday', ANNIVERSARY: 'Anniversary', DAIRY_DUE: 'Dairy instalment', DUE_PAYMENT: 'Payment due', LOAN_DUE: 'Loan due', CUSTOM: 'Message' };
const STATUS: Record<string, string> = { QUEUED: 'Waiting', SENDING: 'Sending', SENT: 'Sent', FAILED: 'Failed', SKIPPED: 'Not sent' };
const AUTO: [string, string][] = [['BIRTHDAY', 'Birthday greeting (09:00 on the day)'], ['ANNIVERSARY', 'Anniversary greeting (09:00 on the day)']];

/** SMS: gateway status, the message log, and the wording of the automatic messages. */
export function MessagesPage() {
  const role = useAuth(s => s.user!.role), qc = useQueryClient(), admin = hasPermission(role, 'message.configure');
  const [status, setStatus] = useState(''), [page, setPage] = useState(1);
  const st = useQuery({ queryKey: ['sms-status'], queryFn: () => api<any>('/messages/status') });
  const list = useQuery({ queryKey: ['messages', status, page], queryFn: () => api<any>('/messages', { query: { status: status || undefined, page, limit: 20 } }) });
  const run = useMutation({ mutationFn: (p: string) => api<any>(p, { body: {} }), onSuccess: () => qc.invalidateQueries({ queryKey: ['messages'] }) });
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / 20));
  return (
    <div className="mx-auto max-w-5xl p-6">
      <h1 className="font-display text-2xl">Messages</h1>
      <p className="text-sm text-muted">SMS to customers: birthday and anniversary greetings, reminders about dues, and messages you send yourself.</p>
      {st.data && !st.data.configured && <p className="mt-3 rounded border border-warn px-3 py-2 text-sm text-warn" role="status">No SMS gateway is set up, so messages are kept here but not sent. Ask whoever manages the server to add the gateway settings (see the deployment notes).</p>}
      {st.data?.configured && <p className="mt-3 text-sm text-muted">Gateway: {st.data.provider}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
        <Button onClick={() => run.mutate('/messages/dispatch')} busy={run.isPending}>Send waiting messages</Button>
        <Button onClick={() => run.mutate('/messages/greetings/run')} busy={run.isPending}>Queue today's greetings now</Button>
        <label className="text-muted">Show<select className={`${inputCls} ml-2`} value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="">All</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        {run.data && <span className="text-muted">{'sent' in run.data ? `Sent ${run.data.sent}, waiting ${run.data.pending}` : `Queued: ${run.data.birthdays} birthday, ${run.data.anniversaries} anniversary`}</span>}
      </div>
      <div className="mt-3 overflow-x-auto rounded-lg border border-line bg-paper"><table className="w-full text-sm">
        <thead><tr className="border-b border-line text-left text-muted"><th className="p-3 font-medium">When</th><th className="p-3 font-medium">To</th><th className="p-3 font-medium">Message</th><th className="p-3 font-medium">Status</th></tr></thead>
        <tbody>{(list.data?.items ?? []).map((m: any) => (
          <tr key={m._id} className="border-b border-line last:border-0 align-top"><td className="p-3 text-muted whitespace-nowrap">{dateTimeIST(m.createdAt)}</td>
            <td className="p-3">{m.customerId ? <Link className="underline" to={`/customers/${m.customerId}`}>{m.customerName ?? 'Customer'}</Link> : m.to}<div className="text-xs text-muted">{KIND[m.kind]}</div></td>
            <td className="p-3">{m.body}</td><td className="p-3 text-xs">{STATUS[m.status]}{m.error && <div className="text-muted">{m.error}</div>}</td></tr>))}
          {list.data && list.data.items.length === 0 && <tr><td colSpan={4} className="p-6 text-center text-muted">No messages yet.</td></tr>}</tbody></table></div>
      <div className="mt-3 flex items-center justify-end gap-2 text-sm text-muted"><Button disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</Button>Page {page} of {pages}<Button disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Next</Button></div>
      {admin && <Settings />}
    </div>);
}

function Settings() {
  const qc = useQueryClient(), cfg = useQuery({ queryKey: ['sms-settings'], queryFn: () => api<any>('/messages/settings') });
  const [draft, setDraft] = useState<Record<string, string>>({}), [ids, setIds] = useState<Record<string, string>>({});
  const save = useMutation({ mutationFn: (b: object) => api('/messages/settings', { method: 'PUT', body: b }), onSuccess: () => qc.invalidateQueries({ queryKey: ['sms-settings'] }) });
  if (!cfg.data) return null;
  return (
    <section className="mt-10"><h2 className="font-medium">Automatic messages</h2>
      <p className="text-sm text-muted">Use {'{{name}}'} for the customer, {'{{shop}}'} for the shop name. If your SMS provider needs registered templates (DLT), the wording here must match the registered one.</p>
      <div className="mt-3 space-y-4">{[...AUTO, ['DAIRY_DUE', 'Dairy instalment reminder (sent by you from Reminders)'], ['DUE_PAYMENT', 'Payment due reminder'], ['LOAN_DUE', 'Loan due reminder']].map(([k, label]) => (
        <div key={k} className="rounded-lg border border-line bg-paper p-4">
          <div className="flex items-center justify-between"><span className="font-medium">{label}</span>
            {AUTO.some(([a]) => a === k) && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!cfg.data.enabled[k]} onChange={e => save.mutate({ enabled: { [k]: e.target.checked } })} />Send automatically</label>}</div>
          <textarea className={`${inputCls} mt-2 h-20`} value={draft[k] ?? cfg.data.templates[k]} onChange={e => setDraft(d => ({ ...d, [k]: e.target.value }))} />
          <div className="mt-2 flex flex-wrap items-center gap-3"><input className={`${inputCls} max-w-xs`} placeholder="Gateway template id (optional)" value={ids[k] ?? cfg.data.templateIds[k] ?? ''} onChange={e => setIds(d => ({ ...d, [k]: e.target.value }))} />
            <Button onClick={() => save.mutate({ templates: { [k]: draft[k] ?? cfg.data.templates[k] }, templateIds: { [k]: ids[k] ?? cfg.data.templateIds[k] ?? '' } })}>Save</Button></div>
        </div>))}</div>
      {save.error && <p className="mt-2 text-sm text-danger" role="alert">{(save.error as Error).message}</p>}
    </section>);
}
