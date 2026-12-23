import { hasPermission } from '@ajay/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTimeIST, grams } from '@/lib/format';
import { useBranches } from '@/lib/hooks';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { UnsureWindow } from '@/components/ui/UnsureEntry';
import { mgOf } from '@/features/suppliers/bits';
import { useSaveOnce } from '@/offline/saveOnce';

const TYPE: Record<string, string> = { EXCHANGE_IN: 'Old metal taken at billing', MELT_OUT: 'Sent out / melted', ADJUST: 'Adjustment' };

/** Raw (old) metal on hand at each branch: see it, correct it, and move it to another branch. */
export function RawMetalPage() {
  const role = useAuth(s => s.user!.role), qc = useQueryClient(), canWrite = hasPermission(role, 'inventory.write'), canMove = hasPermission(role, 'metal.manage');
  const { data: branches } = useBranches(), name = (id: string) => branches?.find(b => b._id === id)?.name ?? '';
  const [dlg, setDlg] = useState<null | 'adjust' | 'transfer'>(null), [page, setPage] = useState(1);
  const stock = useQuery({ queryKey: ['raw-metal', 'stock'], queryFn: () => api<any[]>('/raw-inventory') });
  const moves = useQuery({ queryKey: ['raw-metal', 'moves', page], queryFn: () => api<any>('/raw-inventory/movements', { query: { page, limit: 15 } }) });
  const tr = useQuery({ queryKey: ['raw-metal', 'transfers'], enabled: canMove, queryFn: () => api<any>('/raw-transfers', { query: { limit: 10 } }) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['raw-metal'] }); qc.invalidateQueries({ queryKey: ['stock-summary'] }); setDlg(null); };
  const pages = Math.max(1, Math.ceil((moves.data?.total ?? 0) / 15));
  return (
    <div className="mx-auto max-w-5xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="font-display text-2xl">Raw metal</h1><p className="text-sm text-muted">Old gold and silver on hand (from exchanges, customers' metal accounts and karigars). It is not jewellery stock.</p></div>
        <div className="flex gap-2">{canMove && <Button variant="primary" onClick={() => setDlg('transfer')}>Send to another branch</Button>}{canWrite && <Button onClick={() => setDlg('adjust')}>Correct stock</Button>}</div></div>
      <div className="mt-4 overflow-x-auto rounded-lg border border-line bg-paper"><table className="w-full text-sm">
        <thead><tr className="border-b border-line text-left text-muted"><th className="p-3 font-medium">Branch</th><th className="p-3 font-medium">Metal</th><th className="p-3 text-right font-medium">Weight</th><th className="p-3 text-right font-medium">Fine weight</th></tr></thead>
        <tbody>{(stock.data ?? []).map((s: any) => <tr key={`${s.branchId}${s.metal}`} className="border-b border-line last:border-0"><td className="p-3 font-medium">{name(s.branchId)}</td><td className="p-3">{s.metal === 'GOLD' ? 'Gold' : 'Silver'}</td><td className="p-3 text-right num">{grams(s.netMg)}</td><td className="p-3 text-right num font-semibold">{grams(s.fineMg)}</td></tr>)}
          {stock.data && stock.data.length === 0 && <tr><td colSpan={4} className="p-6 text-center text-muted">No raw metal yet.</td></tr>}</tbody></table></div>
      {canMove && (tr.data?.items?.length ?? 0) > 0 && <><h2 className="mt-8 font-medium">Recent transfers between branches</h2>
        <ul className="mt-2 divide-y divide-line rounded-lg border border-line bg-paper text-sm">{tr.data.items.map((t: any) => <li key={t._id} className="flex justify-between gap-3 p-3"><span>{t.transferNo} · {name(t.fromBranchId)} → {name(t.toBranchId)}{t.note && <span className="text-muted"> · {t.note}</span>}</span><span className="num">{t.metal === 'GOLD' ? 'Gold' : 'Silver'} {grams(t.netMg)} ({grams(t.fineMg)} fine)</span></li>)}</ul></>}
      <h2 className="mt-8 font-medium">Movements</h2>
      <div className="mt-2 overflow-x-auto rounded-lg border border-line bg-paper"><table className="w-full text-sm">
        <thead><tr className="border-b border-line text-left text-muted"><th className="p-3 font-medium">When</th><th className="p-3 font-medium">Branch</th><th className="p-3 font-medium">What</th><th className="p-3 text-right font-medium">Weight</th><th className="p-3 text-right font-medium">Fine</th></tr></thead>
        <tbody>{(moves.data?.items ?? []).map((m: any) => <tr key={m._id} className="border-b border-line last:border-0 align-top"><td className="p-3 text-muted whitespace-nowrap">{dateTimeIST(m.at)}</td><td className="p-3">{name(m.branchId)}</td><td className="p-3">{TYPE[m.type] ?? m.type} · {m.metal === 'GOLD' ? 'gold' : 'silver'}{m.note && <div className="text-xs text-muted">{m.note}</div>}</td>
          <td className={`p-3 text-right num ${m.netMg < 0 ? 'text-warn' : ''}`}>{m.netMg > 0 ? '+' : ''}{grams(m.netMg)}</td><td className="p-3 text-right num">{m.fineMg > 0 ? '+' : ''}{grams(m.fineMg)}</td></tr>)}</tbody></table></div>
      <div className="mt-3 flex items-center justify-end gap-2 text-sm text-muted"><Button disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</Button>Page {page} of {pages}<Button disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Next</Button></div>
      {dlg === 'adjust' && <Adjust branches={branches ?? []} onClose={() => setDlg(null)} onDone={refresh} />}
      {dlg === 'transfer' && <Transfer branches={branches ?? []} onClose={() => setDlg(null)} onDone={refresh} />}
    </div>);
}

const Weights = ({ net, setNet, fine, setFine }: { net: string; setNet: (v: string) => void; fine: string; setFine: (v: string) => void }) => (
  <div className="grid grid-cols-2 gap-3"><Field label="Weight (g)"><Input inputMode="decimal" value={net} onChange={e => setNet(e.target.value)} /></Field><Field label="Fine weight (g)" hint="pure metal in it"><Input inputMode="decimal" value={fine} onChange={e => setFine(e.target.value)} /></Field></div>);

function Adjust({ branches, onClose, onDone }: { branches: any[]; onClose: () => void; onDone: () => void }) {
  const [branchId, setBranch] = useState(branches[0]?._id ?? ''), [metal, setMetal] = useState('GOLD'), [dir, setDir] = useState<1 | -1>(1), [net, setNet] = useState(''), [fine, setFine] = useState(''), [note, setNote] = useState('');
  const m = useSaveOnce({ path: '/raw-inventory/adjust', body: () => ({ branchId, metal, type: 'ADJUST', netMg: dir * mgOf(net), fineMg: dir * mgOf(fine), note }), text: () => `Raw ${metal.toLowerCase()} ${dir > 0 ? 'raised' : 'lowered'} by ${grams(mgOf(net))}: ${note}`, onSuccess: onDone });
  if (m.unsure) return <UnsureWindow title="Correct raw metal stock" u={m.unsure} onClose={onClose} />;
  return (
    <Modal title="Correct raw metal stock" onClose={onClose}>
      <div className="grid grid-cols-3 gap-3"><Field label="Branch"><select className={inputCls} value={branchId} onChange={e => setBranch(e.target.value)}>{branches.map(b => <option key={b._id} value={b._id}>{b.name}</option>)}</select></Field>
        <Field label="Metal"><select className={inputCls} value={metal} onChange={e => setMetal(e.target.value)}><option value="GOLD">Gold</option><option value="SILVER">Silver</option></select></Field><Field label="Change"><select className={inputCls} value={dir} onChange={e => setDir(Number(e.target.value) as 1 | -1)}><option value={1}>Add</option><option value={-1}>Take off</option></select></Field></div>
      <Weights net={net} setNet={setNet} fine={fine} setFine={setFine} />
      <Field label="Reason"><Input value={note} onChange={e => setNote(e.target.value)} /></Field>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={!branchId || mgOf(net) < 1 || mgOf(fine) < 1 || mgOf(fine) > mgOf(net) || note.trim().length < 3} onClick={() => m.mutate()}>Save</Button>
    </Modal>);
}

function Transfer({ branches, onClose, onDone }: { branches: any[]; onClose: () => void; onDone: () => void }) {
  const [from, setFrom] = useState(branches[0]?._id ?? ''), [to, setTo] = useState(''), [metal, setMetal] = useState('GOLD'), [net, setNet] = useState(''), [fine, setFine] = useState(''), [note, setNote] = useState('');
  const m = useSaveOnce({ path: '/raw-transfers', body: () => ({ fromBranchId: from, toBranchId: to, metal, netMg: mgOf(net), fineMg: mgOf(fine), ...(note && { note }) }), text: () => `Raw ${metal.toLowerCase()} sent to ${branches.find(b => b._id === to)?.name}: ${grams(mgOf(net))}`, onSuccess: onDone });
  if (m.unsure) return <UnsureWindow title="Send raw metal to another branch" u={m.unsure} onClose={onClose} />;
  return (
    <Modal title="Send raw metal to another branch" onClose={onClose}>
      <div className="grid grid-cols-2 gap-3"><Field label="From"><select className={inputCls} value={from} onChange={e => setFrom(e.target.value)}>{branches.map(b => <option key={b._id} value={b._id}>{b.name}</option>)}</select></Field>
        <Field label="To"><select className={inputCls} value={to} onChange={e => setTo(e.target.value)}><option value="">Choose…</option>{branches.filter(b => b._id !== from).map(b => <option key={b._id} value={b._id}>{b.name}</option>)}</select></Field></div>
      <Field label="Metal"><select className={inputCls} value={metal} onChange={e => setMetal(e.target.value)}><option value="GOLD">Gold</option><option value="SILVER">Silver</option></select></Field>
      <Weights net={net} setNet={setNet} fine={fine} setFine={setFine} />
      <Field label="Note (optional)"><Input value={note} onChange={e => setNote(e.target.value)} /></Field>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={!from || !to || mgOf(net) < 1 || mgOf(fine) < 1 || mgOf(fine) > mgOf(net)} onClick={() => m.mutate()}>Send</Button>
    </Modal>);
}
