import { addMonths, hasPermission, loanPlan, payModeLabel, rateForInterest, ratePctText } from '@ajay/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateIST, formatINR, grams, rupeesToPaise, todayIST } from '@/lib/format';
import { useActiveBranch } from '@/lib/hooks';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { UnsureEntry, UnsureWindow } from '@/components/ui/UnsureEntry';
import { PayModeOptions } from '@/components/ui/PayMode';
import { PhotoPick } from '@/components/ui/PhotoPick';
import { PrintButton } from '@/components/ui/PrintPdf';
import { SendPdf } from '@/components/ui/SendPdf';
import { CustomerPicker } from '@/features/pos/CustomerPicker';
import { num, type CustomerLite } from '@/features/pos/types';
import { mgOf } from '@/features/suppliers/bits';
import { useSaveOnce } from '@/offline/saveOnce';

const STATUS: Record<string, string> = { ACTIVE: 'Running', CLOSED: 'Closed', DEFAULTED: 'Defaulted' };

/** Loans against pledged jewellery: give, collect interest and principal, release the items. */
export function LoansPage() {
  const [status, setStatus] = useState('ACTIVE'), [overdue, setOverdue] = useState(false), [adding, setAdding] = useState(false), [openId, setOpenId] = useState(''), [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['loans', status, overdue, page], queryFn: () => api<any>('/loans', { query: { status: overdue ? undefined : status || undefined, overdue: overdue ? 'true' : undefined, page, limit: 20 } }) });
  const pages = Math.max(1, Math.ceil((q.data?.total ?? 0) / 20));
  return (
    <div className="mx-auto max-w-5xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="font-display text-2xl">Loans</h1><p className="text-sm text-muted">Money lent against jewellery the customer leaves with you.</p></div><Button variant="primary" onClick={() => setAdding(true)}>New loan</Button></div>
      <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-muted">
        <label>Show<select className={`${inputCls} ml-2`} value={overdue ? 'OVERDUE' : status} onChange={e => { const v = e.target.value; setOverdue(v === 'OVERDUE'); if (v !== 'OVERDUE') setStatus(v); setPage(1); }}><option value="ACTIVE">Running</option><option value="OVERDUE">Past due date</option><option value="DEFAULTED">Defaulted</option><option value="CLOSED">Closed</option><option value="">All</option></select></label></div>
      <div className="mt-3 overflow-x-auto rounded-lg border border-line bg-paper"><table className="w-full text-sm">
        <thead><tr className="border-b border-line text-left text-muted"><th className="p-3 font-medium">Loan</th><th className="p-3 font-medium">Customer</th><th className="p-3 text-right font-medium">Principal owed</th><th className="p-3 text-right font-medium">Interest due</th><th className="p-3 font-medium">Due date</th><th className="p-3 font-medium">Status</th></tr></thead>
        <tbody>{(q.data?.items ?? []).map((l: any) => (
          <tr key={l._id} className="cursor-pointer border-b border-line last:border-0 hover:bg-gold-wash" onClick={() => setOpenId(l._id)}>
            <td className="p-3 font-medium">{l.loanNo}<div className="text-xs font-normal text-muted">{l.startDate} · {ratePctText(l.ratePctPerMonth)} / month</div></td><td className="p-3">{l.customer?.name}</td>
            <td className="p-3 text-right num">{formatINR(l.outstandingPaise)}</td><td className="p-3 text-right num">{formatINR(l.interestDuePaise)}</td>
            <td className={`p-3 ${l.overdue ? 'text-danger' : ''}`}>{l.maturityDate}{l.overdue && ' · overdue'}</td><td className="p-3 text-xs">{STATUS[l.status]}</td></tr>))}
          {q.data && q.data.items.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-muted">No loans here.</td></tr>}</tbody></table></div>
      <div className="mt-3 flex items-center justify-end gap-2 text-sm text-muted"><Button disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</Button>Page {page} of {pages}<Button disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Next</Button></div>
      {adding && <NewLoan onClose={() => setAdding(false)} onDone={(l: any) => { setAdding(false); setOpenId(l._id); q.refetch(); }} />}
      {openId && <LoanDetail id={openId} onClose={() => setOpenId('')} onChanged={() => q.refetch()} />}
    </div>);
}

interface ItemRow { key: number; description: string; metal: 'GOLD' | 'SILVER'; karat: string; purity: string; gross: string; net: string; value: string; photos: string[] }
const blankItem = (): ItemRow => ({ key: Date.now() + Math.random(), description: '', metal: 'GOLD', karat: '22', purity: '92.5', gross: '', net: '', value: '', photos: [] });

function NewLoan({ onClose, onDone }: { onClose: () => void; onDone: (l: any) => void }) {
  const branch = useActiveBranch();
  const [cust, setCust] = useState<CustomerLite | null>(null), [items, setItems] = useState<ItemRow[]>([blankItem()]), [principal, setPrincipal] = useState(''), [rateText, setRate] = useState('2'), [typedInterest, setTypedInterest] = useState<string | null>(null), [months, setMonths] = useState('12');
  const [mode, setMode] = useState('UPI'), [start, setStart] = useState(todayIST()), [note, setNote] = useState(''), [ack, setAck] = useState(false), [needAck, setNeedAck] = useState(false);
  const upd = (k: number, p: Partial<ItemRow>) => setItems(r => r.map(x => (x.key === k ? { ...x, ...p } : x)));
  const total = items.reduce((s, i) => s + rupeesToPaise(num(i.value)), 0), p = rupeesToPaise(num(principal)), maxLtv = Math.floor(total * 0.75);
  // interest: either the % is typed and the amount follows, or the amount is typed and the % follows
  const rate = typedInterest === null ? num(rateText) : rateForInterest(p, rupeesToPaise(num(typedInterest))), term = Math.round(num(months)) || 12, due = addMonths(start || todayIST(), term), plan = loanPlan(p, rate, start || todayIST(), due);
  const body = () => ({ customerId: cust!._id, branchId: branch!._id, principalPaise: p, ratePctPerMonth: rate, tenureMonths: term, startDate: start, mode, ...(note && { note }), ...(ack && { acknowledgeCashLimit: true }),
    items: items.map(i => ({ description: i.description.trim(), metal: i.metal, ...(i.metal === 'GOLD' ? { karat: Number(i.karat) } : { purityPct: num(i.purity) }), grossMg: mgOf(i.gross), netMg: mgOf(i.net || i.gross), valuePaise: rupeesToPaise(num(i.value)), ...(i.photos.length && { photos: i.photos }) })) });
  const save = useSaveOnce({ path: '/loans', body, text: () => `Loan to ${cust!.name}: ${formatINR(p)} (${mode})`, onSuccess: onDone, onError: e => { if (e instanceof ApiError && e.code === 'CASH_LIMIT') setNeedAck(true); } });
  const ok = !!cust && !!branch && p >= 100 && items.every(i => i.description.trim().length >= 2 && mgOf(i.gross) >= 1 && num(i.value) > 0) && rate >= 0 && rate <= 10 && (!needAck || ack);
  if (save.unsure) return <UnsureWindow title="New loan" u={save.unsure} onClose={onClose} />;
  return (
    <Modal title="New loan" onClose={onClose}>
      <Field label="Customer"><CustomerPicker value={cust} onChange={setCust} /></Field>
      <div className="space-y-2"><div className="text-sm font-medium">Items pledged</div>
        {items.map(i => (
          <div key={i.key} className="space-y-2 rounded border border-line p-3 text-sm">
            <div className="flex gap-2"><Input placeholder="e.g. Gold bangles (2)" value={i.description} onChange={e => upd(i.key, { description: e.target.value })} />{items.length > 1 && <button aria-label="Remove" className="text-muted hover:text-danger" onClick={() => setItems(r => r.filter(x => x.key !== i.key))}>✕</button>}</div>
            <div className="grid grid-cols-2 gap-2">
              <select className={inputCls} value={i.metal} onChange={e => upd(i.key, { metal: e.target.value as any })}><option value="GOLD">Gold</option><option value="SILVER">Silver</option></select>
              {i.metal === 'GOLD' ? <select className={inputCls} value={i.karat} onChange={e => upd(i.key, { karat: e.target.value })}><option value="22">22K</option><option value="18">18K</option><option value="24">24K</option></select> : <Input inputMode="decimal" placeholder="Purity %" value={i.purity} onChange={e => upd(i.key, { purity: e.target.value })} />}
              <Input inputMode="decimal" placeholder="Gross g" value={i.gross} onChange={e => upd(i.key, { gross: e.target.value })} /><Input inputMode="decimal" placeholder="Net g (blank = gross)" value={i.net} onChange={e => upd(i.key, { net: e.target.value })} />
            </div>
            <Input inputMode="decimal" placeholder="Appraised value ₹" value={i.value} onChange={e => upd(i.key, { value: e.target.value })} />
            <PhotoPick photos={i.photos} onChange={photos => upd(i.key, { photos })} label="Add photo of the jewellery" /></div>))}
        <button className="text-sm underline" onClick={() => setItems(r => [...r, blankItem()])}>+ Another item</button></div>
      <p className="text-sm text-muted">Pledged value {formatINR(total)} · most that can be lent (75%) {formatINR(maxLtv)}</p>
      <div className="grid grid-cols-2 gap-3"><Field label="Amount lent (₹)"><Input inputMode="decimal" value={principal} onChange={e => setPrincipal(e.target.value)} /></Field><Field label="Months"><Input inputMode="numeric" value={months} onChange={e => setMonths(e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label="Interest % per month"><Input inputMode="decimal" value={typedInterest === null ? rateText : p > 0 ? String(Number(rate.toFixed(3))) : ''} onChange={e => { setRate(e.target.value); setTypedInterest(null); }} /></Field>
        <Field label="Interest ₹ per month"><Input inputMode="decimal" value={typedInterest ?? (plan.monthlyPaise ? String(plan.monthlyPaise / 100) : '')} disabled={p < 100} placeholder={p < 100 ? 'enter the amount lent first' : '0'} onChange={e => setTypedInterest(e.target.value)} /></Field></div>
      {rate > 10 && <p className="text-sm text-danger">Interest can be at most 10% per month ({formatINR(Math.floor(p / 10))}).</p>}
      {p >= 100 && rate <= 10 && <dl className="space-y-1 rounded border border-line p-3 text-sm">
        <div className="flex justify-between"><dt className="text-muted">Interest per month ({ratePctText(rate)})</dt><dd className="num">{formatINR(plan.monthlyPaise)}</dd></div>
        <div className="flex justify-between"><dt className="text-muted">Interest until {dateIST(due)} ({plan.days} days)</dt><dd className="num">{formatINR(plan.interestPaise)}</dd></div>
        <div className="flex justify-between font-medium"><dt>To pay on the due date</dt><dd className="num">{formatINR(plan.totalPaise)}</dd></div>
        <p className="text-xs text-muted">Interest is counted per day, 30 days to a month. All three amounts are printed on the pledge slip.</p></dl>}
      <div className="grid grid-cols-2 gap-3"><Field label="Paid out by"><select className={inputCls} value={mode} onChange={e => setMode(e.target.value)}><PayModeOptions /></select></Field><Field label="Date"><Input type="date" value={start} max={todayIST()} onChange={e => setStart(e.target.value)} /></Field></div>
      {needAck && <label className="flex items-start gap-2 text-sm text-warn"><input type="checkbox" className="mt-1" checked={ack} onChange={e => setAck(e.target.checked)} />This is a large cash loan. Tick to confirm you have checked it is allowed.</label>}
      {save.error && !needAck && <p className="text-sm text-danger" role="alert">{(save.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={save.isPending} disabled={!ok} onClick={() => save.mutate()}>Give the loan</Button>
    </Modal>);
}

function LoanDetail({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const role = useAuth(s => s.user!.role), qc = useQueryClient(), admin = role === 'ADMIN', canManage = hasPermission(role, 'loan.manage');
  const q = useQuery({ queryKey: ['loan', id], queryFn: () => api<any>(`/loans/${id}`) });
  const [interest, setInterest] = useState(''), [principal, setPrincipal] = useState(''), [mode, setMode] = useState('CASH'), [reason, setReason] = useState(''), [def, setDef] = useState(false), [paid, setPaid] = useState<any>(null), [hist, setHist] = useState('');
  const refresh = () => { qc.invalidateQueries({ queryKey: ['loan', id] }); qc.invalidateQueries({ queryKey: ['daybook'] }); onChanged(); setInterest(''); setPrincipal(''); };
  const pay = useSaveOnce({ path: `/loans/${id}/pay`, body: () => ({ interestPaise: rupeesToPaise(num(interest)), principalPaise: rupeesToPaise(num(principal)), mode }),
    text: () => `Loan payment: ${formatINR(rupeesToPaise(num(interest)))} interest and ${formatINR(rupeesToPaise(num(principal)))} principal (${mode})`, onSuccess: r => { setPaid(r?.payment ?? null); refresh(); } });
  const release = useMutation({ mutationFn: () => api(`/loans/${id}/release`, { body: {} }), onSuccess: refresh });
  const markDefault = useMutation({ mutationFn: () => api(`/loans/${id}/default`, { body: { reason } }), onSuccess: () => { setDef(false); refresh(); } });
  const l = q.data;
  if (!l) return <Modal title="Loan" onClose={onClose}><p className="text-sm text-muted">{q.isError ? (q.error as Error).message : 'Opening…'}</p></Modal>;
  const open = l.status !== 'CLOSED', plan = loanPlan(l.principalPaise, l.ratePctPerMonth, l.startDate, l.maturityDate);
  const slip = (no: string) => `/loans/${id}/payments/${encodeURIComponent(no)}/pdf`, sums = (no: string) => l.txns.filter((t: any) => t.voucherNo === no && t.kind !== 'DISBURSE').reduce((s: number, t: any) => s + t.amountPaise, 0);
  const receiptText = (no: string) => `Dear ${l.customer?.name ?? 'customer'}, we have received ${formatINR(sums(no))} for your loan ${l.loanNo}. Receipt ${no}. - Ajay Jewellers`;
  const firstOf = (t: any, n: number) => ['INTEREST', 'PRINCIPAL'].includes(t.kind) && t.voucherNo && l.txns.findIndex((x: any) => x.voucherNo === t.voucherNo) === n;
  return (
    <Modal title={l.loanNo} onClose={onClose}>
      <p className="text-sm text-muted"><Link className="underline" to={`/customers/${l.customerId}`}>{l.customer?.name}</Link> · {l.startDate} · {ratePctText(l.ratePctPerMonth)} per month ({formatINR(plan.monthlyPaise)} at the start) · due {l.maturityDate} · {STATUS[l.status]}{l.overdue && <span className="text-danger"> · overdue</span>}</p>
      <div className="grid grid-cols-3 gap-3 text-sm">
        <div className="rounded border border-line p-3"><div className="text-muted">Lent</div><div className="num font-semibold">{formatINR(l.principalPaise)}</div></div>
        <div className="rounded border border-line p-3"><div className="text-muted">Principal owed</div><div className="num font-semibold">{formatINR(l.outstandingPaise)}</div></div>
        <div className="rounded border border-line p-3"><div className="text-muted">Interest due today</div><div className="num font-semibold">{formatINR(l.interestDuePaise)}</div></div>
      </div>
      <p className="text-sm">To close today: <b className="num">{formatINR(l.totalToClosePaise)}</b></p>
      <div className="text-sm"><div className="font-medium">Pledged items</div><ul className="mt-1 space-y-1 text-muted">{l.items.map((i: any, n: number) => <li key={n}>{i.description} — {i.metal === 'GOLD' ? `${i.karat ?? ''}K gold` : 'silver'}, net {grams(i.netMg)}, valued {formatINR(i.valuePaise)}{i.photos?.length > 0 && <span className="mt-1 flex flex-wrap gap-2">{i.photos.map((u: string) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt={i.description} className="h-14 w-14 rounded border border-line object-cover" /></a>)}</span>}</li>)}</ul></div>
      <div className="flex flex-wrap items-start gap-2"><PrintButton kind="receipt" variant="ghost" label="Pledge slip" path={`/loans/${id}/receipt/pdf`} />
        <SendPdf path={`/loans/${id}/receipt/pdf`} filename={`${l.loanNo}.pdf`} mobile={l.customer?.mobile} text={`Dear ${l.customer?.name ?? 'customer'}, here is the slip for your loan ${l.loanNo} of ${formatINR(l.principalPaise)}, due on ${dateIST(l.maturityDate)}. - Ajay Jewellers`} /></div>
      {paid && (
        <div className="space-y-2 rounded border border-gold bg-gold-wash p-3 text-sm" role="status">
          <p><b>{formatINR(paid.interestPaise + paid.principalPaise)} received.</b> Receipt {paid.voucherNo}. Still open: {formatINR(paid.principalAfterPaise + paid.interestDueAfterPaise)}.</p>
          <div className="flex flex-wrap items-start gap-2"><PrintButton kind="receipt" label="Print the slip" path={slip(paid.voucherNo)} /><SendPdf path={slip(paid.voucherNo)} filename={`${paid.voucherNo}.pdf`} mobile={l.customer?.mobile} text={`Dear ${l.customer?.name ?? 'customer'}, we have received ${formatINR(paid.interestPaise + paid.principalPaise)} for your loan ${l.loanNo}. Receipt ${paid.voucherNo}. - Ajay Jewellers`} /></div>
        </div>)}
      {pay.unsure && canManage && <div className="rounded border border-line p-3"><UnsureEntry u={pay.unsure} /></div>}
      {open && canManage && !pay.unsure && (
        <div className="space-y-2 rounded border border-line p-3">
          <div className="text-sm font-medium">Collect payment</div>
          <div className="grid grid-cols-3 gap-2"><Field label="Interest ₹"><Input inputMode="decimal" value={interest} onChange={e => setInterest(e.target.value)} placeholder={(l.interestDuePaise / 100).toString()} /></Field><Field label="Principal ₹"><Input inputMode="decimal" value={principal} onChange={e => setPrincipal(e.target.value)} /></Field>
            <Field label="By"><select className={inputCls} value={mode} onChange={e => setMode(e.target.value)}><PayModeOptions /></select></Field></div>
          {pay.error && <p className="text-sm text-danger" role="alert">{(pay.error as Error).message}</p>}
          <div className="flex flex-wrap gap-2"><Button variant="primary" busy={pay.isPending} disabled={num(interest) + num(principal) <= 0} onClick={() => pay.mutate()}>Save payment</Button>
            <Button busy={release.isPending} onClick={() => release.mutate()}>Release the items</Button>{admin && l.status === 'ACTIVE' && <Button variant="ghost" onClick={() => setDef(true)}>Mark defaulted</Button>}</div>
          {release.error && <p className="text-sm text-danger" role="alert">{(release.error as Error).message}</p>}
        </div>)}
      {def && <div className="space-y-2"><Field label="Reason"><Input value={reason} onChange={e => setReason(e.target.value)} /></Field><Button variant="danger" busy={markDefault.isPending} disabled={reason.trim().length < 3} onClick={() => markDefault.mutate()}>Confirm default</Button></div>}
      <div className="text-sm"><div className="font-medium">History</div><ul className="mt-1 space-y-1 text-muted">{l.txns.map((t: any, n: number) => <li key={t._id} className="flex justify-between gap-2"><span>{t.asOf ?? ''} · {{ DISBURSE: 'Loan given', INTEREST: 'Interest received', PRINCIPAL: 'Principal received', RELEASE: 'Items released', DEFAULT: 'Marked defaulted' }[t.kind as 'DISBURSE']}{t.mode ? ` (${payModeLabel(t.mode)})` : ''}{t.voucherNo && t.kind !== 'DISBURSE' ? ` · ${t.voucherNo}` : ''}{firstOf(t, n) && <button className="ml-2 underline" onClick={() => setHist(t.voucherNo)}>Slip</button>}</span><span className="num">{t.amountPaise ? formatINR(t.amountPaise) : ''}</span></li>)}</ul>
        {hist && <div className="mt-2 flex flex-wrap items-start gap-2 rounded border border-line p-3"><PrintButton kind="receipt" label={`Print ${hist}`} path={slip(hist)} /><SendPdf path={slip(hist)} filename={`${hist}.pdf`} mobile={l.customer?.mobile} text={receiptText(hist)} /></div>}</div>
    </Modal>);
}
