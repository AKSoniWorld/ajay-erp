import { hasPermission, payModeLabel } from '@ajay/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTimeIST, formatINR } from '@/lib/format';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { Money } from '@/components/ui/Money';
import { UnsureEntry } from '@/components/ui/UnsureEntry';
import { OutboxOp, deleteOp, outbox, putOp } from '@/offline/db';
import { Entry, unsureEntries } from '@/offline/saveOnce';
import { useSync } from '@/offline/store';
import { syncNow } from '@/offline/sync';

const badge: Record<string, string> = { PENDING: 'text-gold-deep', SENDING: 'text-gold-deep', APPLIED: 'text-ok', NEEDS_REVIEW: 'text-warn', FAILED: 'text-danger', RESOLVED: 'text-muted' };
const word: Record<string, string> = { PENDING: 'Waiting to send', SENDING: 'Sending…', APPLIED: 'Sent', NEEDS_REVIEW: 'Sent — the owner has to check it', FAILED: 'Not accepted', RESOLVED: 'Handled by the owner' };

export function SyncPage() {
  const user = useAuth(s => s.user)!, { counts, syncing } = useSync();
  const [ops, setOps] = useState<OutboxOp[]>([]);
  useEffect(() => { let on = true; const load = async () => on && setOps((await outbox()).reverse()); load(); const t = setInterval(load, 2500); return () => { on = false; clearInterval(t); }; }, [counts]);
  const refresh = async () => { setOps((await outbox()).reverse()); await useSync.getState().refresh(); };
  const retry = async (o: OutboxOp) => { await putOp({ ...o, status: 'PENDING', error: undefined }); await refresh(); void syncNow(); };
  const discard = async (o: OutboxOp) => { if (window.confirm('Discard this item? It will not be sent.')) { await deleteOp(o.clientUuid); await refresh(); } };

  return (
    <div className="mx-auto max-w-4xl p-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl">Sync</h1>
        <Button onClick={() => void syncNow()} busy={syncing}>Sync now</Button>
      </div>
      <p className="mt-1 text-sm text-muted">Bills and dairy instalments made while offline are kept on this device and sent automatically when the internet is back.</p>

      <ToCheck />

      <h2 className="mt-6 font-medium">On this device</h2>
      {ops.length === 0 ? <p className="mt-2 text-sm text-muted">Nothing waiting. Everything has been sent.</p> : (
        <div className="mt-2 overflow-x-auto rounded-lg border border-line bg-paper">
          <table className="w-full text-sm">
            <tbody>{ops.map(o => (
              <tr key={o.clientUuid} className="border-b border-line align-top last:border-0">
                <td className="p-3 text-muted whitespace-nowrap">{dateTimeIST(new Date(o.createdAt))}</td>
                <td className="p-3"><div className="font-medium">{o.label}</div>{o.provisionalNo && <div className="text-xs text-muted">{o.provisionalNo}{o.result?.invoiceNumber ? ` → ${o.result.invoiceNumber}` : o.result?.receiptNo ? ` → ${o.result.receiptNo}` : ''}</div>}
                  {o.error && <div className="mt-1 text-xs text-danger">{o.error}</div>}</td>
                <td className="p-3 text-right">{o.amountPaise !== undefined && <Money paise={o.amountPaise} />}</td>
                <td className={`p-3 whitespace-nowrap ${badge[o.status]}`}>{word[o.status]}</td>
                <td className="p-3 text-right whitespace-nowrap">
                  {o.status === 'FAILED' && <><Button variant="ghost" onClick={() => retry(o)}>Try again</Button><Button variant="ghost" onClick={() => discard(o)}>Discard</Button></>}
                </td>
              </tr>))}
            </tbody>
          </table>
        </div>)}

      {(user.role === 'ADMIN' || user.role === 'OWNER') && hasPermission(user.role, 'invoice.void') && <ReviewQueue />}
    </div>
  );
}

/** Payments and other entries that got no clear answer. They are shown in their own windows too, but nobody may open those again. */
function ToCheck() {
  const n = useSync(s => s.counts.unsure), [list, setList] = useState<{ key: string; entry: Entry }[]>([]);
  // an entry stays on the screen until its result has been read, so the list only grows here
  useEffect(() => { useSync.getState().refresh().catch(() => undefined); }, []);
  useEffect(() => { unsureEntries().then(l => setList(old => [...old, ...l.filter(x => x.entry && !old.some(o => o.key === x.key))])).catch(() => undefined); }, [n]);
  if (!list.length) return null;
  return (
    <section className="mt-6"><h2 className="font-medium">Entries to check</h2>
      <ul className="mt-2 space-y-3">{list.map(u => (
        <li key={u.key} className="rounded-lg border border-line bg-paper p-4"><UnsureEntry u={{ ...u, settle: () => setList(l => l.filter(x => x.key !== u.key)) }} />
          {u.entry.page && <Link to={u.entry.page} className="mt-2 inline-block text-sm text-gold-deep underline">Open the page where it was entered</Link>}</li>))}</ul></section>);
}

/** Bills and instalments sent from a device that the server could not finish by itself (price differs, discount above the limit, dairy short…). */
function ReviewQueue() {
  const qc = useQueryClient(), [note, setNote] = useState<Record<string, string>>({}), [done, setDone] = useState('');
  const q = useQuery({ queryKey: ['sync-ops'], queryFn: () => api<{ items: any[] }>('/sync/ops'), refetchInterval: 30_000 });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['sync-ops'] }); void qc.invalidateQueries({ queryKey: ['invoices'] }); void syncNow(); };
  const resolve = useMutation({ mutationFn: (id: string) => api(`/sync/ops/${id}/resolve`, { body: { note: note[id] } }), onSuccess: refresh });
  const finish = useMutation({ mutationFn: (id: string) => api<{ invoiceNumber: string }>(`/sync/ops/${id}/finish`, { method: 'POST', body: {} }), onSuccess: r => { setDone(`Bill ${r.invoiceNumber} is finished.`); refresh(); } });
  const items = q.data?.items ?? [];
  return (
    <section className="mt-10">
      <h2 className="font-medium">Needs your decision</h2>
      <p className="mt-1 text-sm text-muted">These were made without internet and the server did not record them by itself.</p>
      {done && <p className="mt-2 text-sm text-ok" role="status">{done}</p>}
      {items.length === 0 ? <p className="mt-2 text-sm text-muted">Nothing to review.</p> : (
        <div className="mt-2 space-y-3">{items.map(o => {
          const s = o.sale, d = o.dairy, bill = s?.bill, held = o.status === 'NEEDS_REVIEW' && bill, paid = (s?.payments ?? []).filter((p: any) => p.amountPaise > 0);
          const diff = held && typeof bill.pricedPaise === 'number' ? s.paidPaise - bill.pricedPaise : 0;
          return (
            <div key={o._id} className="rounded-lg border border-line bg-paper p-4 text-sm">
              <div className="flex justify-between gap-3"><b>{s ? 'Bill' : 'Dairy instalment'} {o.result?.provisionalNo ?? d?.provisionalNo ?? ''}</b><span className="text-muted">{dateTimeIST(s?.at ?? d?.at ?? o.createdAt)} · {o.status === 'FAILED' ? 'not accepted' : 'held'}</span></div>
              {(s?.customer ?? d?.customer) && <div>{(s?.customer ?? d.customer).name} <span className="text-muted">{(s?.customer ?? d.customer).mobile}</span>{d?.schemeNo && <span className="text-muted"> · {d.schemeNo}</span>}</div>}
              {bill?.items?.length > 0 && <div className="text-muted">{bill.items.map((i: any) => `${i.name}${i.qty > 1 ? ` × ${i.qty}` : ''}`).join(', ')}</div>}
              {s && <div className="mt-1 flex flex-wrap gap-x-5"><span>Customer's bill <Money paise={s.paidPaise} strong /></span>{held && <span>By the ERP <Money paise={bill.pricedPaise} /></span>}{diff !== 0 && <span className="text-warn">{diff > 0 ? 'more' : 'less'} by <Money paise={Math.abs(diff)} /></span>}</div>}
              {paid.length > 0 && <div className="text-muted">Paid: {paid.map((p: any) => `${payModeLabel(p.mode)} ${formatINR(p.amountPaise)}`).join(', ')}</div>}
              {d && <div className="mt-1">Paid {payModeLabel(d.mode)} <Money paise={d.amountPaise} strong /></div>}
              {o.error && <p className="mt-1 text-danger">{o.error.replace(/^Price differs:.*$/, 'The price on the device was not the same as in the ERP (an item or a rate had changed).')}</p>}
              {held && bill.status !== 'CANCELLED' && (
                <div className="mt-3"><Button variant="primary" busy={finish.isPending && finish.variables === o._id} disabled={finish.isPending} onClick={() => finish.mutate(o._id)}>{bill.status === 'FINAL' ? `Already finished as ${bill.number}: remove from this list` : `Finish at ${formatINR(s.paidPaise)}, as the customer paid`}</Button>
                  {bill.status !== 'FINAL' && diff !== 0 && <p className="mt-1 text-xs text-muted">The date and rates of that sale are kept. The difference goes into the {diff < 0 ? 'discount' : 'discount or the making charge'} on the bill.</p>}</div>)}
              {finish.error && finish.variables === o._id && <p className="mt-2 text-danger" role="alert">{(finish.error as Error).message}</p>}
              {o.result?.invoiceId && <Link to={`/invoices/${o.result.invoiceId}`} className="mt-2 inline-block text-gold-deep underline">Open the held bill</Link>}
              {d?.schemeId && <Link to={`/dairy/${d.schemeId}`} className="mt-2 inline-block text-gold-deep underline">Open the scheme</Link>}
              <div className="mt-3 flex gap-2">
                <Input placeholder="Handled another way? Write what was done" value={note[o._id] ?? ''} onChange={e => setNote({ ...note, [o._id]: e.target.value })} />
                <Button disabled={(note[o._id] ?? '').trim().length < 3} busy={resolve.isPending && resolve.variables === o._id} onClick={() => resolve.mutate(o._id)}>Mark handled</Button>
              </div>
            </div>);
        })}
        </div>)}
    </section>
  );
}
