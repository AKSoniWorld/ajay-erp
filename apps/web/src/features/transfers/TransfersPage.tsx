import { hasPermission } from '@ajay/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTimeIST } from '@/lib/format';
import { useActiveBranch, useBranches } from '@/lib/hooks';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { UnsureWindow } from '@/components/ui/UnsureEntry';
import { ProductPicker } from '@/features/products/ProductPicker';
import { useSaveOnce } from '@/offline/saveOnce';
import { HuidChoice, useHuidChoice } from './huidChoice';

type Look = [string, string];
const STATUS: Record<string, Look> = {
  PENDING: ['Not sent yet', 'text-warn'], APPROVED: ['Not sent yet', 'text-warn'], IN_TRANSIT: ['Sent — waiting for acceptance', 'text-gold-deep'],
  RECEIVED: ['Accepted', 'text-ok'], REJECTED: ['Rejected — back at the sender', 'text-danger'], CANCELLED: ['Taken back', 'text-muted'] };
/** A piece that was sold first: the branch it came from confirms afterwards. */
const SOLD: Record<string, Look> = { PENDING: ['Already sold — waiting for confirmation', 'text-warn'], RECEIVED: ['Confirmed', 'text-ok'], REJECTED: ['Not confirmed', 'text-danger'], CANCELLED: ['Withdrawn', 'text-muted'] };
const look = (t: any, status = t.status): Look => (t.forItem && SOLD[status]) || STATUS[status];

/** The names of all branches. An owner sees only his own ones elsewhere, but goods go to and come from the others. */
export function useBranchNames() {
  const role = useAuth(s => s.user!.role);
  const q = useQuery({ queryKey: ['branch-names'], queryFn: () => api<{ _id: string; name: string; code: string }[]>('/transfers/branches'), staleTime: 5 * 60_000, enabled: hasPermission(role, 'transfer.create') });
  return { all: q.data ?? [], name: (id: any) => q.data?.find(b => b._id === String(id))?.name ?? 'another branch' };
}
const useWaiting = () => { const role = useAuth(s => s.user!.role); return useQuery({ queryKey: ['transfers', 'waiting-count'], queryFn: () => api<any>('/transfers', { query: { waiting: 'true', limit: 1 } }), enabled: hasPermission(role, 'transfer.create') }).data?.total ?? 0; };

/** On the home page: goods that another branch has sent and that nobody has answered yet. */
export function TransferNotice({ className = '' }: { className?: string }) {
  const n = useWaiting();
  if (!n) return null;
  return <p className={`rounded border border-warn bg-gold-wash p-3 text-sm ${className}`} role="status">{n === 1 ? 'A transfer between branches is' : `${n} transfers between branches are`} waiting for an answer. <Link to="/transfers?waiting=1" className="font-medium underline">Accept or reject</Link></p>;
}

export function TransfersPage() {
  const [sp] = useSearchParams(), [status, setStatus] = useState(sp.get('waiting') ? 'waiting' : ''), [page, setPage] = useState(1), [creating, setCreating] = useState(false), [openId, setOpenId] = useState('');
  const qc = useQueryClient(), { name } = useBranchNames(), waiting = useWaiting();
  const list = useQuery({ queryKey: ['transfers', status, page], queryFn: () => api('/transfers', { query: { ...(status === 'waiting' ? { waiting: 'true' } : { status }), page, limit: 20 } }), placeholderData: keepPreviousData });
  const items: any[] = list.data?.items ?? [], pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / 20));
  const refresh = () => { for (const k of ['transfers', 'stock', 'products', 'product', 'item-source', 'huid']) qc.invalidateQueries({ queryKey: [k] }); };
  const show = (s: string) => { setStatus(s); setPage(1); };
  return (
    <div className="mx-auto max-w-5xl p-6">
      <div className="flex items-center justify-between gap-3"><h1 className="font-display text-2xl">Transfers between branches</h1><Button variant="primary" onClick={() => setCreating(true)}>Send goods to a branch</Button></div>
      <p className="mt-1 text-sm text-muted">The sending branch makes the transfer and its stock goes down at once. The other branch accepts it, and the goods are its stock; or rejects it with a reason, and they go back to the sender.</p>
      {waiting > 0 && status !== 'waiting' && <p className="mt-4 rounded border border-warn bg-gold-wash p-3 text-sm" role="status">{waiting === 1 ? '1 transfer is' : `${waiting} transfers are`} waiting for an answer. <button className="font-medium underline" onClick={() => show('waiting')}>Show</button></p>}
      <select aria-label="Status" className={`${inputCls} mt-4 !w-auto`} value={status} onChange={e => show(e.target.value)}>
        <option value="">All transfers</option><option value="waiting">Waiting for an answer</option><option value="IN_TRANSIT">Sent, not accepted yet</option><option value="RECEIVED">Accepted</option><option value="REJECTED">Rejected</option><option value="CANCELLED">Taken back</option></select>
      <div className="mt-3 overflow-x-auto rounded-lg border border-line bg-paper">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-line text-left text-muted"><th className="p-3 font-medium">Transfer</th><th className="p-3 font-medium">From → To</th><th className="p-3 text-right font-medium">Pieces</th><th className="p-3 font-medium">Status</th><th className="p-3 font-medium">Started</th></tr></thead>
          <tbody>{items.map(t => (
            <tr key={t._id} className="cursor-pointer border-b border-line last:border-0 hover:bg-gold-wash" onClick={() => setOpenId(t._id)}>
              <td className="p-3 font-medium">{t.number}</td><td className="p-3">{name(t.fromBranchId)} → {name(t.toBranchId)}</td>
              <td className="p-3 text-right num">{t.items.reduce((s: number, i: any) => s + i.qty, 0)}</td><td className={`p-3 ${look(t)[1]}`}>{look(t)[0]}</td>
              <td className="p-3 whitespace-nowrap text-muted">{dateTimeIST(t.createdAt)}</td></tr>))}
            {!list.isLoading && items.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-muted">{status === 'waiting' ? 'Nothing is waiting for an answer.' : 'No transfers yet.'}</td></tr>}</tbody>
        </table>
      </div>
      <div className="mt-3 flex items-center justify-between text-sm text-muted"><span>{list.data?.total ?? 0} transfers</span>
        <span className="flex items-center gap-2"><Button disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</Button>Page {page} of {pages}<Button disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Next</Button></span></div>
      {creating && <NewTransfer onClose={() => setCreating(false)} onDone={t => { refresh(); setCreating(false); setOpenId(t._id); }} />}
      {openId && <TransferDialog id={openId} onClose={() => setOpenId('')} onChanged={refresh} />}
    </div>
  );
}

function NewTransfer({ onClose, onDone }: { onClose: () => void; onDone: (t: any) => void }) {
  const { data: mine = [] } = useBranches(), active = useActiveBranch(), { all, name } = useBranchNames();
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [note, setNote] = useState(''), [lines, setLines] = useState<{ p: any; qty: number }[]>([]);
  const src = from || active?._id || mine[0]?._id || '';
  const huid = useHuidChoice(lines.map(l => ({ productId: l.p._id, name: l.p.name, qty: l.qty })), src, true);
  const add = (p: any) => setLines(ls => (ls.some(l => l.p._id === p._id) ? ls : [...ls, { p, qty: 1 }]));
  const set = (id: string, qty: number) => setLines(ls => ls.map(l => (l.p._id === id ? { ...l, qty: Math.max(1, Math.min(1000, qty || 1)) } : l)));
  const tooMany = lines.find(l => l.p.stockQty !== undefined && l.qty > l.p.stockQty);
  const m = useSaveOnce({ path: '/transfers', body: () => ({ fromBranchId: src, toBranchId: to, items: lines.map(l => ({ productId: l.p._id, qty: l.qty })), ...(huid.withHuid.length && { huids: huid.body() }), ...(note && { note }) }), text: () => `Stock transfer to ${name(to)}: ${lines.reduce((s, l) => s + l.qty, 0)} pieces`, onSuccess: onDone });
  if (m.unsure) return <UnsureWindow title="Send goods to a branch" u={m.unsure} onClose={onClose} />;
  return (
    <Modal title="Send goods to a branch" onClose={onClose}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="From"><select className={inputCls} value={src} onChange={e => { setFrom(e.target.value); setLines([]); if (e.target.value === to) setTo(''); }}>{mine.map(b => <option key={b._id} value={b._id}>{b.name}</option>)}</select></Field>
        <Field label="To"><select className={inputCls} value={to} onChange={e => setTo(e.target.value)}><option value="">Choose…</option>{all.filter(b => b._id !== src).map(b => <option key={b._id} value={b._id}>{b.name}</option>)}</select></Field>
      </div>
      <ProductPicker branchId={src} onPick={add} />
      <ul className="divide-y divide-line">{lines.map(l => (
        <li key={l.p._id} className="flex items-center gap-2 py-2 text-sm"><span className="min-w-0 flex-1"><span className="block truncate font-medium">{l.p.name}</span><span className="text-xs text-muted">{l.p.sku} · {l.p.stockQty ?? 0} here</span></span>
          <input type="number" min={1} aria-label={`Pieces of ${l.p.name}`} className={`${inputCls} num !w-20`} value={l.qty} onChange={e => set(l.p._id, Number(e.target.value))} />
          <button aria-label={`Remove ${l.p.name}`} className="text-muted hover:text-danger" onClick={() => setLines(ls => ls.filter(x => x.p._id !== l.p._id))}>✕</button></li>))}</ul>
      <HuidChoice c={huid} />
      <Field label="Note (optional)"><Input value={note} onChange={e => setNote(e.target.value)} /></Field>
      {tooMany && <p className="text-sm text-danger" role="alert">Only {tooMany.p.stockQty} of {tooMany.p.name} are here.</p>}
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <p className="text-xs text-muted">The pieces leave your stock now.{to && ` ${name(to)} has to accept them.`}</p>
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={!to || !lines.length || !!tooMany || !huid.ready} onClick={() => m.mutate()}>Send</Button>
    </Modal>);
}

export function TransferDialog({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const user = useAuth(s => s.user!), qc = useQueryClient(), { name } = useBranchNames();
  const q = useQuery({ queryKey: ['transfer', id], queryFn: () => api<any>(`/transfers/${id}`) }), t = q.data;
  const [reason, setReason] = useState(''), [asking, setAsking] = useState<'reject' | 'cancel' | null>(null);
  const act = useMutation({
    mutationFn: ({ verb, body }: { verb: string; body?: object }) => api(`/transfers/${id}/${verb}`, { method: 'POST', body: body ?? {} }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['transfer', id] }); qc.invalidateQueries({ queryKey: ['huid'] }); onChanged(); setAsking(null); setReason(''); },
  });
  const at = (b: string) => user.role === 'ADMIN' || user.branchIds.includes(b), sender = !!t && at(t.fromBranchId), receiver = !!t && at(t.toBranchId);
  const open = t?.status === 'IN_TRANSIT', before = !!t && ['PENDING', 'APPROVED'].includes(t.status), sold = !!t?.forItem;       // before: not sent yet
  const leaving = before && sender;                                                                                               // the pieces leave this branch with the next step
  const huid = useHuidChoice(t?.items ?? [], t?.fromBranchId ?? '', leaving);
  if (!t) return <Modal title="Transfer" onClose={onClose}><p className="text-sm text-muted">{q.isError ? (q.error as Error).message : 'Opening…'}</p></Modal>;
  const pieces = t.items.reduce((s: number, i: any) => s + i.qty, 0), [label, color] = look(t);
  const go = (verb: string, text: string, withHuids = false) => <Button variant="primary" busy={act.isPending} disabled={withHuids && !huid.ready} onClick={() => act.mutate({ verb, body: withHuids && huid.withHuid.length ? { huids: huid.body() } : {} })}>{text}</Button>;
  return (
    <Modal title={t.number} onClose={onClose}>
      <p className="text-sm">{name(t.fromBranchId)} → {name(t.toBranchId)} · <span className={color}>{label}</span></p>
      {sold && <p className="rounded border border-line bg-canvas p-3 text-sm">{name(t.toBranchId)} sold {pieces === 1 ? 'this piece' : `these ${pieces} pieces`}{t.forItem.invoiceNumber && <> on bill <b>{t.forItem.invoiceNumber}</b></>} as {t.forItem.name} ({t.forItem.sku}), and says it came from {name(t.fromBranchId)}.{t.status === 'PENDING' && ` When ${name(t.fromBranchId)} confirms, ${pieces} piece${pieces === 1 ? '' : 's'} leave${pieces === 1 ? 's' : ''} its stock.`}</p>}
      <table className="w-full text-sm"><tbody>{t.items.map((i: any) => <tr key={String(i.productId)} className="border-b border-line"><td className="py-1.5"><div className="font-medium">{i.name}</div><div className="text-xs text-muted">{i.sku}</div>{i.huids?.length > 0 && <div className="text-xs">HUID: {i.huids.join(', ')}</div>}</td><td className="py-1.5 text-right num">{i.qty}</td></tr>)}</tbody></table>
      {t.note && <p className="text-sm text-muted">{t.note}</p>}
      <ol className="space-y-1 text-xs text-muted">{t.history.map((h: any, n: number) => <li key={n}>{dateTimeIST(h.at)} — {look(t, h.status)[0]}{h.note ? ` (${h.note})` : ''}</li>)}</ol>
      {leaving && <HuidChoice c={huid} />}
      {act.error && <p className="text-sm text-danger" role="alert">{(act.error as Error).message}</p>}

      {asking ? (
        <div className="space-y-2"><Input autoFocus placeholder="Reason" aria-label="Reason" value={reason} onChange={e => setReason(e.target.value)} />
          <div className="flex gap-2"><Button variant="danger" busy={act.isPending} disabled={reason.trim().length < 3} onClick={() => act.mutate({ verb: asking, body: { reason: reason.trim() } })}>{asking === 'reject' ? 'Reject' : sold ? 'Withdraw' : 'Take the goods back'}</Button><Button onClick={() => setAsking(null)}>Back</Button></div></div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {open && receiver && <>{go('accept', 'Accept — goods received')}<Button onClick={() => setAsking('reject')}>Reject</Button></>}
          {open && sender && <Button variant="ghost" onClick={() => setAsking('cancel')}>Take back</Button>}
          {before && sold && sender && <>{go('accept', 'Yes, it was our piece', true)}<Button onClick={() => setAsking('reject')}>No</Button></>}
          {before && sold && receiver && <Button variant="ghost" onClick={() => setAsking('cancel')}>Withdraw</Button>}
          {before && !sold && sender && <>{go('dispatch', 'Handed over — send', true)}<Button variant="ghost" onClick={() => setAsking('cancel')}>Cancel</Button></>}
          {before && !sold && receiver && !sender && <Button onClick={() => setAsking('reject')}>Reject</Button>}
          {open && sender && !receiver && <p className="w-full text-xs text-muted">{name(t.toBranchId)} has to accept or reject this.</p>}
        </div>)}
    </Modal>);
}
