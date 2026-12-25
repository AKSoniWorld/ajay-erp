import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { formatINR, grams, rupeesToPaise } from '@/lib/format';
import { useActiveBranch } from '@/lib/hooks';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { UnsureWindow } from '@/components/ui/UnsureEntry';
import { PrintButton } from '@/components/ui/PrintPdf';
import { PayModeOptions } from '@/components/ui/PayMode';
import { num } from '@/features/pos/types';
import { useSaveOnce } from '@/offline/saveOnce';

/** What the owner is about to lock in: today's rate, the grams, the money used — shown BEFORE confirming, and re-checked by the server. */
function Preview({ p, leftOverLabel }: { p: any; leftOverLabel: string }) {
  return (
    <div className="rounded-lg border border-gold bg-gold-wash p-4 text-sm">
      <div className="flex justify-between"><span className="text-muted">Rate today ({p.karat}K)</span>
        <span className="num font-semibold">{formatINR(p.ratePerGramPaise)} / g{p.rateSource === 'BRANCH' && <span className="ml-2 rounded bg-paper px-1 text-[10px] uppercase text-gold-deep">branch rate</span>}</span></div>
      <div className="mt-1 flex justify-between"><span className="text-muted">Gold the customer gets</span><span className="num text-xl font-semibold">{grams(p.goldMg)}</span></div>
      <div className="mt-1 flex justify-between"><span className="text-muted">Money used</span><span className="num">{formatINR(p.convertedPaise)}</span></div>
      {p.leftOverPaise > 0 && <div className="mt-1 flex justify-between text-xs text-muted"><span>{leftOverLabel}</span><span className="num">{formatINR(p.leftOverPaise)}</span></div>}
    </div>);
}

const KaratSelect = ({ value, onChange }: { value: 22 | 18; onChange: (k: 22 | 18) => void }) => (
  <Field label="Gold purity"><div className="flex gap-2">{([22, 18] as const).map(k => (
    <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}
      className={`flex-1 rounded border px-3 py-2 text-sm ${value === k ? 'border-gold bg-gold-wash font-medium text-gold-deep' : 'border-line bg-paper'}`}>{k} Karat</button>))}</div></Field>);

function Done({ lot, onClose }: { lot: any; onClose: () => void }) {
  return (
    <Modal title="Gold entitlement created" onClose={onClose}>
      <p className="text-sm"><b>{lot.entitlementNo}</b> — {grams(lot.goldMg)} of {lot.karat}K gold locked at {formatINR(lot.ratePerGramPaise)} per gram for {formatINR(lot.amountPaise)}.</p>
      {lot.residuePaise > 0 && <p className="text-xs text-muted">{formatINR(lot.residuePaise)} was too small to buy another milligram and was kept as ordinary advance.</p>}
      <div className="flex gap-2"><PrintButton kind="receipt" label="Print receipt" path={`/gold/entitlements/${lot._id}/receipt/pdf`} /><Button onClick={onClose}>Done</Button></div>
    </Modal>);
}

/** Dairy "rate cut": turn the scheme's balance into gold. The scheme's own branch rate is used. */
export function DairyGoldDialog({ scheme, onClose, onDone }: { scheme: any; onClose: () => void; onDone: () => void }) {
  const [karat, setKarat] = useState<22 | 18>(22), [amount, setAmount] = useState(''), [confirm, setConfirm] = useState(false);
  const amountPaise = amount.trim() ? rupeesToPaise(num(amount)) : undefined;
  const prev = useQuery({ queryKey: ['gold-preview', scheme._id, karat, amountPaise], retry: false, refetchInterval: 30_000,
    queryFn: () => api<any>('/gold/preview', { body: { karat, schemeId: scheme._id, ...(amountPaise && { amountPaise }) } }) });
  const save = useSaveOnce({
    path: '/gold/dairy-conversions', key: `/gold/dairy-conversions:${scheme._id}`,
    body: () => ({ schemeId: scheme._id, karat, expectedRatePaise: prev.data.ratePerGramPaise, ...(amountPaise && { amountPaise }), ...(confirm && { confirmForfeitBonus: true }) }),
    text: () => `Dairy savings ${scheme.schemeNo} to gold: ${formatINR(amountPaise ?? scheme.balancePaise)} at ${formatINR(prev.data.ratePerGramPaise)}/g (${karat}K)`,
    onSuccess: onDone, onError: e => { if (e instanceof ApiError && e.code === 'RATE_CHANGED') prev.refetch(); },
  });
  if (save.data) return <Done lot={save.data} onClose={onClose} />;
  const needsBonusConfirm = !!prev.data?.forfeitsBonus;
  if (save.unsure) return <UnsureWindow title="Convert dairy savings to gold" u={save.unsure} onClose={onClose} />;
  return (
    <Modal title="Convert dairy savings to gold" onClose={onClose}>
      <p className="text-sm text-muted">{scheme.schemeNo} · balance {formatINR(scheme.balancePaise)}. The balance is turned into gold at today's selling rate, and can be used later on a jewellery bill.</p>
      <KaratSelect value={karat} onChange={setKarat} />
      <Field label="Amount to convert (₹)" hint="Leave blank to convert the whole balance"><Input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder={(scheme.balancePaise / 100).toFixed(2)} /></Field>
      {prev.data && <Preview p={prev.data} leftOverLabel="Stays in the dairy scheme (less than 1 mg of gold)" />}
      {prev.isError && <p className="text-sm text-danger" role="alert">{(prev.error as Error).message}</p>}
      {needsBonusConfirm && (
        <label className="flex items-start gap-2 text-sm text-warn"><input type="checkbox" className="mt-1" checked={confirm} onChange={e => setConfirm(e.target.checked)} />
          This scheme is not complete yet. Converting now cancels its bonus. Tick to confirm.</label>)}
      {save.error && <p className="text-sm text-danger" role="alert">{(save.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={save.isPending} disabled={!prev.data || prev.data.goldMg < 1 || (needsBonusConfirm && !confirm)} onClick={() => save.mutate()}>
        Confirm conversion{prev.data ? ` — ${grams(prev.data.goldMg)}` : ''}</Button>
    </Modal>);
}

/** Gold rate-locked advance: today's money (or part of the advance already held) becomes a fixed weight of gold. */
export function LockedAdvanceDialog({ customerId, advanceBalance, onClose, onDone }: { customerId: string; advanceBalance: number; onClose: () => void; onDone: () => void }) {
  const branch = useActiveBranch();
  const [karat, setKarat] = useState<22 | 18>(22), [amount, setAmount] = useState(''), [from, setFrom] = useState<'PAYMENT' | 'ADVANCE_BALANCE'>('PAYMENT');
  const [mode, setMode] = useState('CASH'), [ref, setRef] = useState(''), [note, setNote] = useState('');
  const amountPaise = rupeesToPaise(num(amount));
  const prev = useQuery({ queryKey: ['gold-preview', 'lock', branch?._id, karat, amountPaise], enabled: !!branch && amountPaise >= 100, retry: false, refetchInterval: 30_000,
    queryFn: () => api<any>('/gold/preview', { body: { karat, branchId: branch!._id, amountPaise } }) });
  const save = useSaveOnce({
    path: '/gold/locked-advances', key: `/gold/locked-advances:${customerId}`,
    body: () => ({ customerId, branchId: branch!._id, amountPaise, karat, from, expectedRatePaise: prev.data.ratePerGramPaise, ...(from === 'PAYMENT' && { mode, ...(ref && { ref }) }), ...(note && { note }) }),
    text: () => `Gold locked for ${formatINR(amountPaise)} at ${formatINR(prev.data.ratePerGramPaise)}/g (${karat}K)`,
    onSuccess: onDone, onError: e => { if (e instanceof ApiError && e.code === 'RATE_CHANGED') prev.refetch(); },
  });
  if (save.data) return <Done lot={save.data} onClose={onClose} />;
  if (save.unsure) return <UnsureWindow title="Gold rate-locked advance" u={save.unsure} onClose={onClose} />;
  return (
    <Modal title="Gold rate-locked advance" onClose={onClose}>
      <p className="text-sm text-muted">The customer pays an advance today and keeps today's gold rate for the weight it buys. Different from an ordinary advance, which is only money.</p>
      <KaratSelect value={karat} onChange={setKarat} />
      <Field label="Advance amount (₹)"><Input autoFocus inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></Field>
      {advanceBalance > 0 && (
        <Field label="Money comes from"><select className={inputCls} value={from} onChange={e => setFrom(e.target.value as any)}>
          <option value="PAYMENT">New payment received now</option><option value="ADVANCE_BALANCE">Advance already held ({formatINR(advanceBalance)})</option></select></Field>)}
      {from === 'PAYMENT' && <>
        <Field label="Paid by"><select className={inputCls} value={mode} onChange={e => setMode(e.target.value)}><PayModeOptions /></select></Field>
        <Field label="Reference (optional)"><Input value={ref} onChange={e => setRef(e.target.value)} /></Field></>}
      <Field label="Note (optional)"><Input value={note} onChange={e => setNote(e.target.value)} /></Field>
      {prev.data && <Preview p={prev.data} leftOverLabel={from === 'PAYMENT' ? 'Too small to buy gold — kept as ordinary advance' : 'Stays in the advance (less than 1 mg of gold)'} />}
      {prev.isError && <p className="text-sm text-danger" role="alert">{(prev.error as Error).message}</p>}
      {save.error && <p className="text-sm text-danger" role="alert">{(save.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={save.isPending} disabled={!branch || !prev.data || prev.data.goldMg < 1 || (from === 'ADVANCE_BALANCE' && amountPaise > advanceBalance)} onClick={() => save.mutate()}>
        Confirm and issue receipt{prev.data ? ` — ${grams(prev.data.goldMg)}` : ''}</Button>
    </Modal>);
}

/** Admin: undo an unused entitlement. */
export function ReverseGoldDialog({ lot, onClose, onDone }: { lot: any; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState(''), [mode, setMode] = useState('CASH');
  const paid = lot.source?.kind === 'PAYMENT';
  const m = useMutation({ mutationFn: () => api(`/gold/entitlements/${lot._id}/reverse`, { body: { reason, ...(paid && { refundMode: mode }) } }), onSuccess: onDone });
  return (
    <Modal title={`Reverse ${lot.entitlementNo}`} onClose={onClose}>
      <p className="text-sm text-muted">{lot.source?.kind === 'DAIRY' ? 'The money goes back into the dairy scheme.' : paid ? `${formatINR(lot.amountPaise)} is handed back to the customer.` : 'The money goes back into the customer\'s advance.'} Only an unused entitlement can be reversed.</p>
      {paid && <Field label="Refunded by"><select className={inputCls} value={mode} onChange={e => setMode(e.target.value)}><PayModeOptions /></select></Field>}
      <Field label="Reason"><Input value={reason} onChange={e => setReason(e.target.value)} /></Field>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="danger" className="w-full" busy={m.isPending} disabled={reason.trim().length < 3} onClick={() => m.mutate()}>Reverse entitlement</Button>
    </Modal>);
}

/** Admin: correct the gold left in a lot (e.g. give back gold after an invoice was returned). */
export function AdjustGoldDialog({ lot, onClose, onDone }: { lot: any; onClose: () => void; onDone: () => void }) {
  const [type, setType] = useState('CREDIT'), [g, setG] = useState(''), [reason, setReason] = useState('');
  const mg = Math.round(num(g) * 1000);
  const m = useSaveOnce({ path: `/gold/entitlements/${lot._id}/adjust`, body: () => ({ type, goldMg: mg, reason }), text: () => `${lot.entitlementNo}: ${grams(mg)} ${type === 'CREDIT' ? 'given back' : 'taken out'}: ${reason}`, onSuccess: onDone });
  if (m.unsure) return <UnsureWindow title={`Correct ${lot.entitlementNo}`} u={m.unsure} onClose={onClose} />;
  return (
    <Modal title={`Correct ${lot.entitlementNo}`} onClose={onClose}>
      <p className="text-sm text-muted">Left: {grams(lot.remainingMg)} · used: {grams(lot.redeemedMg)}. Giving back can only return gold that was used; it can never add gold that was not paid for.</p>
      <Field label="Change"><select className={inputCls} value={type} onChange={e => setType(e.target.value)}><option value="CREDIT">Give back used gold</option><option value="DEBIT">Take gold out</option></select></Field>
      <Field label="Grams"><Input inputMode="decimal" value={g} onChange={e => setG(e.target.value)} /></Field>
      <Field label="Reason"><Input value={reason} onChange={e => setReason(e.target.value)} /></Field>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={mg < 1 || reason.trim().length < 3} onClick={() => m.mutate()}>Save correction</Button>
    </Modal>);
}
