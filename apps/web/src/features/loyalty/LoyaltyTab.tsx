import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { dateTimeIST, formatINR } from '@/lib/format';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { UnsureWindow } from '@/components/ui/UnsureEntry';
import { useSaveOnce } from '@/offline/saveOnce';

const KIND: Record<string, string> = { EARN: 'Earned on a bill', REDEEM: 'Used on a bill', REVERSE_EARN: 'Taken back (credit note)', REVERSE_REDEEM: 'Given back (credit note)', ADJUST: 'Correction' };

/** A customer's loyalty points: balance and history. */
export function LoyaltyTab({ customerId, isAdmin }: { customerId: string; isAdmin: boolean }) {
  const qc = useQueryClient(), [page, setPage] = useState(1), [adj, setAdj] = useState(false);
  const bal = useQuery({ queryKey: ['loyalty-balance', customerId], queryFn: () => api<any>(`/customers/${customerId}/loyalty`) });
  const st = useQuery({ queryKey: ['loyalty-statement', customerId, page], queryFn: () => api<any>(`/customers/${customerId}/loyalty/statement`, { query: { page, limit: 15 } }) });
  const pages = Math.max(1, Math.ceil((st.data?.total ?? 0) / 15)), b = bal.data;
  const refresh = () => { qc.invalidateQueries({ queryKey: ['loyalty-balance', customerId] }); qc.invalidateQueries({ queryKey: ['loyalty-statement', customerId] }); setAdj(false); };
  return (
    <div className="mt-3 space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-line bg-paper p-4"><div className="text-sm text-muted">Points now</div><div className="mt-1 text-2xl font-semibold num">{b?.points ?? 0}</div><div className="text-xs text-muted">worth {formatINR(b?.valuePaise ?? 0)}</div></div>
        <div className="rounded-lg border border-line bg-paper p-4"><div className="text-sm text-muted">Earned so far</div><div className="mt-1 text-2xl font-semibold num">{b?.lifetimeEarned ?? 0}</div></div>
        {isAdmin && <div className="flex items-center"><Button onClick={() => setAdj(true)}>Give or take away points</Button></div>}
      </div>
      <div className="overflow-x-auto rounded-lg border border-line bg-paper"><table className="w-full text-sm">
        <thead><tr className="border-b border-line text-left text-muted"><th className="p-3 font-medium">When</th><th className="p-3 font-medium">What</th><th className="p-3 text-right font-medium">Points</th><th className="p-3 text-right font-medium">Balance</th><th className="p-3 font-medium">Bill</th></tr></thead>
        <tbody>{(st.data?.items ?? []).map((e: any) => <tr key={e._id} className="border-b border-line last:border-0 align-top"><td className="p-3 text-muted whitespace-nowrap">{dateTimeIST(e.at)}</td><td className="p-3">{KIND[e.kind]}{e.valuePaise ? <span className="text-xs text-muted"> · {formatINR(e.valuePaise)} off</span> : null}{e.note && <div className="text-xs text-muted">{e.note}</div>}</td>
          <td className={`p-3 text-right num ${e.points < 0 ? 'text-warn' : ''}`}>{e.points > 0 ? '+' : ''}{e.points}</td><td className="p-3 text-right num">{e.balanceAfter}</td><td className="p-3">{e.invoiceId ? <Link className="underline" to={`/invoices/${e.invoiceId}`}>{e.invoiceNumber}</Link> : ''}</td></tr>)}
          {st.data && st.data.items.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-muted">No points yet.</td></tr>}</tbody></table></div>
      <div className="flex items-center justify-end gap-2 text-sm text-muted"><Button disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</Button>Page {page} of {pages}<Button disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Next</Button></div>
      {adj && <Adjust customerId={customerId} onClose={() => setAdj(false)} onDone={refresh} />}
    </div>);
}

function Adjust({ customerId, onClose, onDone }: { customerId: string; onClose: () => void; onDone: () => void }) {
  const [pts, setPts] = useState(''), [reason, setReason] = useState('');
  const m = useSaveOnce({ path: '/loyalty/adjust', key: `/loyalty/adjust:${customerId}`, body: () => ({ customerId, points: Number(pts), reason }), text: () => `Loyalty points ${Number(pts) > 0 ? '+' : ''}${Number(pts)}: ${reason}`, onSuccess: onDone });
  if (m.unsure) return <UnsureWindow title="Adjust loyalty points" u={m.unsure} onClose={onClose} />;
  return (
    <Modal title="Adjust loyalty points" onClose={onClose}>
      <Field label="Points (use − to take away)"><Input autoFocus inputMode="numeric" value={pts} onChange={e => setPts(e.target.value.replace(/[^\d-]/g, ''))} /></Field><Field label="Reason"><Input value={reason} onChange={e => setReason(e.target.value)} /></Field>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={!Number(pts) || reason.trim().length < 3} onClick={() => m.mutate()}>Save</Button>
    </Modal>);
}
