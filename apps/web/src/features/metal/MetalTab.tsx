import { hasPermission } from '@ajay/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTimeIST, formatINR, grams } from '@/lib/format';
import { useActiveBranch } from '@/lib/hooks';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { UnsureWindow } from '@/components/ui/UnsureEntry';
import { num } from '@/features/pos/types';
import { mgOf } from '@/features/suppliers/bits';
import { useSaveOnce } from '@/offline/saveOnce';

const KIND: Record<string, string> = { DEPOSIT: 'Metal given to the shop', WITHDRAW: 'Metal taken back', BILL_USE: 'Used on a bill', ADJUST: 'Correction' };
const purityOf = (metal: string, karat: string, pct: string) => (metal === 'GOLD' ? ({ 24: 100, 22: 91.6, 18: 75 } as Record<number, number>)[Number(karat)] : num(pct));

/** A customer's metal account: pure gold and silver the shop keeps for them. */
export function MetalTab({ customerId }: { customerId: string }) {
  const role = useAuth(s => s.user!.role), qc = useQueryClient(), canManage = hasPermission(role, 'metal.manage'), isAdmin = role === 'ADMIN';
  const [page, setPage] = useState(1), [dlg, setDlg] = useState<null | 'DEPOSIT' | 'WITHDRAW' | 'ADJUST'>(null);
  const bal = useQuery({ queryKey: ['metal-balance', customerId], queryFn: () => api<any>(`/customers/${customerId}/metal`) });
  const st = useQuery({ queryKey: ['metal-statement', customerId, page], queryFn: () => api<any>(`/customers/${customerId}/metal/statement`, { query: { page, limit: 15 } }) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['metal-balance', customerId] }); qc.invalidateQueries({ queryKey: ['metal-statement', customerId] }); qc.invalidateQueries({ queryKey: ['raw-metal'] }); setDlg(null); };
  const pages = Math.max(1, Math.ceil((st.data?.total ?? 0) / 15)), b = bal.data;
  return (
    <div className="mt-3 space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-line bg-paper p-4"><div className="text-sm text-muted">Gold in the account (fine)</div><div className="mt-1 text-2xl font-semibold num">{grams(b?.goldFineMg ?? 0)}</div></div>
        <div className="rounded-lg border border-line bg-paper p-4"><div className="text-sm text-muted">Silver in the account (fine)</div><div className="mt-1 text-2xl font-semibold num">{grams(b?.silverFineMg ?? 0)}</div></div>
      </div>
      <p className="text-sm text-muted">The shop keeps this metal for the customer. It counts as pure (fine) weight, so metal can be handed in as one purity and taken back as another. On a jewellery bill the customer can pay with gold from here.</p>
      {canManage && <div className="flex flex-wrap gap-2"><Button variant="primary" onClick={() => setDlg('DEPOSIT')}>Customer gives metal</Button><Button onClick={() => setDlg('WITHDRAW')}>Customer takes metal</Button>{isAdmin && <Button variant="ghost" onClick={() => setDlg('ADJUST')}>Correct</Button>}</div>}
      <div className="overflow-x-auto rounded-lg border border-line bg-paper"><table className="w-full text-sm">
        <thead><tr className="border-b border-line text-left text-muted"><th className="p-3 font-medium">When</th><th className="p-3 font-medium">What</th><th className="p-3 text-right font-medium">Weight</th><th className="p-3 text-right font-medium">Fine weight</th><th className="p-3 text-right font-medium">Balance</th><th className="p-3 font-medium">Bill / slip</th></tr></thead>
        <tbody>{(st.data?.items ?? []).map((e: any) => (
          <tr key={e._id} className="border-b border-line last:border-0 align-top"><td className="p-3 text-muted whitespace-nowrap">{dateTimeIST(e.at)}</td>
            <td className="p-3">{KIND[e.kind]} · {e.metal === 'GOLD' ? 'gold' : 'silver'}{e.purityPct ? ` ${e.purityPct}%` : ''}{e.valuePaise ? <div className="text-xs text-muted">worth {formatINR(e.valuePaise)} at {formatINR(e.ratePerFineGramPaise)} per fine g</div> : null}{e.note && <div className="text-xs text-muted">{e.note}</div>}</td>
            <td className="p-3 text-right num">{e.netMg ? grams(e.netMg) : ''}</td><td className={`p-3 text-right num ${e.fineMg < 0 ? 'text-warn' : ''}`}>{e.fineMg > 0 ? '+' : ''}{grams(e.fineMg)}</td><td className="p-3 text-right num">{grams(e.balanceAfterFineMg)}</td>
            <td className="p-3 text-xs">{e.invoiceId ? <Link className="underline" to={`/invoices/${e.invoiceId}`}>{e.invoiceNumber}</Link> : e.voucherNo}</td></tr>))}
          {st.data && st.data.items.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-muted">No metal has been deposited yet.</td></tr>}</tbody></table></div>
      <div className="flex items-center justify-end gap-2 text-sm text-muted"><Button disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</Button>Page {page} of {pages}<Button disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Next</Button></div>
      {(dlg === 'DEPOSIT' || dlg === 'WITHDRAW') && <Move kind={dlg} customerId={customerId} onClose={() => setDlg(null)} onDone={refresh} />}
      {dlg === 'ADJUST' && <Adjust customerId={customerId} onClose={() => setDlg(null)} onDone={refresh} />}
    </div>);
}

function Move({ kind, customerId, onClose, onDone }: { kind: 'DEPOSIT' | 'WITHDRAW'; customerId: string; onClose: () => void; onDone: () => void }) {
  const branch = useActiveBranch(), dep = kind === 'DEPOSIT';
  const [metal, setMetal] = useState('GOLD'), [karat, setKarat] = useState('22'), [purity, setPurity] = useState('92.5'), [net, setNet] = useState(''), [raw, setRaw] = useState(true), [note, setNote] = useState('');
  const fine = Math.round((mgOf(net) * purityOf(metal, karat, purity)) / 100);
  const path = `/metal-accounts/${dep ? 'deposit' : 'withdraw'}`;
  const m = useSaveOnce({ path, key: `${path}:${customerId}`, body: () => ({ customerId, branchId: branch!._id, metal, ...(metal === 'GOLD' ? { karat: Number(karat) } : { purityPct: num(purity) }), netMg: mgOf(net), ...(dep ? { toRawStock: raw } : { fromRawStock: raw }), ...(note && { note }) }),
    text: () => `${dep ? 'Customer gives metal' : 'Customer takes metal'}: ${grams(mgOf(net))} ${metal.toLowerCase()}, ${grams(fine)} fine`, onSuccess: onDone });
  if (m.unsure) return <UnsureWindow title={dep ? 'Customer gives metal' : 'Customer takes metal'} u={m.unsure} onClose={onClose} />;
  return (
    <Modal title={dep ? 'Customer gives metal' : 'Customer takes metal'} onClose={onClose}>
      <p className="text-sm text-muted">{dep ? 'The pure (fine) weight is added to the customer\'s account.' : 'You can give the metal in any purity: what is taken off the account is its pure weight.'}</p>
      <div className="grid grid-cols-2 gap-3"><Field label="Metal"><select className={inputCls} value={metal} onChange={e => setMetal(e.target.value)}><option value="GOLD">Gold</option><option value="SILVER">Silver</option></select></Field>
        {metal === 'GOLD' ? <Field label="Purity"><select className={inputCls} value={karat} onChange={e => setKarat(e.target.value)}><option value="22">22K</option><option value="18">18K</option><option value="24">24K</option></select></Field> : <Field label="Purity %"><Input inputMode="decimal" value={purity} onChange={e => setPurity(e.target.value)} /></Field>}</div>
      <Field label="Weight of the metal (g)"><Input autoFocus inputMode="decimal" value={net} onChange={e => setNet(e.target.value)} /></Field>
      {fine > 0 && <p className="rounded bg-gold-wash p-3 text-sm">{dep ? 'Added to the account' : 'Taken off the account'}: <b className="num">{grams(fine)}</b> fine {metal === 'GOLD' ? 'gold' : 'silver'}</p>}
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={raw} onChange={e => setRaw(e.target.checked)} /><span>{dep ? 'Add the metal to this branch\'s raw metal stock' : 'Take the metal out of this branch\'s raw metal stock'}<span className="block text-xs text-muted">Leave ticked when the metal physically comes into / leaves the shop.</span></span></label>
      <Field label="Note (optional)"><Input value={note} onChange={e => setNote(e.target.value)} /></Field>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={!branch || fine < 1 || (metal === 'SILVER' && num(purity) <= 0)} onClick={() => m.mutate()}>{dep ? 'Save deposit' : 'Save withdrawal'}</Button>
    </Modal>);
}

function Adjust({ customerId, onClose, onDone }: { customerId: string; onClose: () => void; onDone: () => void }) {
  const branch = useActiveBranch(), [metal, setMetal] = useState('GOLD'), [dir, setDir] = useState<1 | -1>(1), [g, setG] = useState(''), [reason, setReason] = useState('');
  const m = useSaveOnce({ path: '/metal-accounts/adjust', key: `/metal-accounts/adjust:${customerId}`, body: () => ({ customerId, branchId: branch!._id, metal, fineMg: dir * mgOf(g), reason }), text: () => `Metal account ${dir > 0 ? 'raised' : 'lowered'} by ${grams(mgOf(g))} fine ${metal.toLowerCase()}: ${reason}`, onSuccess: onDone });
  if (m.unsure) return <UnsureWindow title="Correct the metal account" u={m.unsure} onClose={onClose} />;
  return (
    <Modal title="Correct the metal account" onClose={onClose}>
      <p className="text-sm text-muted">For example, give the gold back after a bill was returned. It cannot go below zero.</p>
      <div className="grid grid-cols-3 gap-3"><Field label="Metal"><select className={inputCls} value={metal} onChange={e => setMetal(e.target.value)}><option value="GOLD">Gold</option><option value="SILVER">Silver</option></select></Field>
        <Field label="Change"><select className={inputCls} value={dir} onChange={e => setDir(Number(e.target.value) as 1 | -1)}><option value={1}>Add</option><option value={-1}>Take off</option></select></Field><Field label="Fine g"><Input inputMode="decimal" value={g} onChange={e => setG(e.target.value)} /></Field></div>
      <Field label="Reason"><Input value={reason} onChange={e => setReason(e.target.value)} /></Field>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={!branch || mgOf(g) < 1 || reason.trim().length < 3} onClick={() => m.mutate()}>Save correction</Button>
    </Modal>);
}
