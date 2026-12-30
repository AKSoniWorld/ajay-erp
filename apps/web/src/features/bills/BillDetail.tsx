import { hasPermission, payModeLabel } from '@ajay/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateIST, dateTimeIST, formatINR, grams } from '@/lib/format';
import { useBranches } from '@/lib/hooks';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { Money } from '@/components/ui/Money';
import { PrintButton } from '@/components/ui/PrintPdf';
import { WhatsAppDialog } from '@/features/messages/WhatsAppDialog';
import { billMessage } from '@ajay/shared';
import { PaymentPanel, paise, payRows } from '@/features/pos/PaymentPanel';
import { PayRow } from '@/features/pos/types';
import { creditValue, statusColor, statusText } from './BillsPage';
import { ReturnDialog, ReturnQuote } from './ReturnDialog';

export function BillDetail() {
  const { id } = useParams(), role = useAuth(s => s.user!.role), qc = useQueryClient(), { data: branches } = useBranches();
  const inv = useQuery({ queryKey: ['invoice', id], queryFn: () => api(`/pos/invoices/${id}`) });
  const view = useQuery({ queryKey: ['invoice-view', id], queryFn: () => api(`/pos/invoices/${id}/customer-view`) });
  const [dialog, setDialog] = useState<'credit' | 'finalize' | 'cancel' | 'wa' | null>(null), [note, setNote] = useState('');
  const refresh = () => { qc.invalidateQueries({ queryKey: ['invoice', id] }); qc.invalidateQueries({ queryKey: ['invoice-view', id] }); qc.invalidateQueries({ queryKey: ['invoices'] }); qc.invalidateQueries({ queryKey: ['bill-returns', id] }); setDialog(null); };
  const canReturn = hasPermission(role, 'invoice.void') && inv.data?.status === 'FINAL' && inv.data?.type === 'SALE';
  const returns = useQuery({ queryKey: ['bill-returns', id], queryFn: () => api<ReturnQuote>(`/pos/invoices/${id}/return-quote`, { body: {} }), enabled: canReturn, retry: false });
  const [photosPick, setPhotos] = useState<boolean | null>(null);
  const verify = useMutation({ mutationFn: () => api<{ ok: boolean }>(`/pos/invoices/${id}/verify`) });

  const b = inv.data, v = view.data;
  if (inv.isLoading) return <div className="p-6 text-sm text-muted">Opening the bill…</div>;
  if (inv.isError || !b) return <div className="p-6"><p className="text-danger">{(inv.error as Error)?.message ?? 'Bill not found'}</p><Link to="/invoices" className="underline">Back to bills</Link></div>;

  const t = b.totals ?? {}, internal = role !== 'STAFF', canVoid = hasPermission(role, 'invoice.void');
  const isFinalSale = b.status === 'FINAL' && b.type === 'SALE', isCN = b.type === 'CREDIT_NOTE', back = isCN ? b.settlement : null;
  const hasPhotos = (b.lines ?? []).some((l: any) => l.photo), photos = photosPick ?? b.printPhotos !== false;
  const backOf = (l: any) => returns.data?.items.find(i => i.productId === String(l.productId))?.qtyReturned ?? 0;
  return (
    <div className="mx-auto max-w-4xl p-6">
      {dialog === 'wa' && <WhatsAppDialog customer={v.customer} initialText={billMessage({ name: v.customer?.name, billNo: b.number, payablePaise: t.finalPayable ?? 0 })} hint="Download the bill PDF (Print button) and attach it in WhatsApp." onClose={() => setDialog(null)} />}
      <Link to="/invoices" className="text-sm text-muted hover:underline">← Bills</Link>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl">{b.number ?? 'Draft bill'}</h1>
          <p className="text-sm text-muted"><span className={statusColor(b)}>{statusText(b)}</span> · {branches?.find((x: any) => x._id === b.branchId)?.name} · {dateTimeIST(b.finalizedAt ?? b.createdAt)}{b.taxMode === 'NON_GST' ? ' · bill of supply (no GST)' : ''}</p>
          {b.orderId && b.orderNo && <p className="text-sm text-muted">For the custom order <Link className="underline" to={`/orders?open=${b.orderId}`}>{b.orderNo}</Link></p>}
          {v?.document?.againstInvoice && <p className="text-sm text-muted">Against bill {v.document.againstInvoice}{v.document.reason ? ` — ${v.document.reason}` : ''}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {hasPhotos && <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={photos} onChange={e => setPhotos(e.target.checked)} />Photos</label>}
          <PrintButton kind="invoice" variant="ghost" path={`/pos/invoices/${id}/pdf${hasPhotos ? `?photos=${photos ? 1 : 0}` : ''}`} />
          {isFinalSale && v?.customer?.mobile && <Button variant="ghost" onClick={() => setDialog('wa')}>WhatsApp</Button>}
          {canVoid && b.status === 'FINAL' && <Button onClick={() => verify.mutate()} busy={verify.isPending}>Check integrity</Button>}
          {canReturn && returns.data?.quote && <Button variant="danger" onClick={() => setDialog('credit')}>Return items</Button>}
          {b.status === 'DRAFT' && <Button variant="primary" onClick={() => setDialog('finalize')}>Finish this bill</Button>}
          {b.status === 'DRAFT' && <Button onClick={() => setDialog('cancel')}>Cancel draft</Button>}
        </div>
      </div>
      {verify.data && <p className={`mt-3 text-sm ${verify.data.ok ? 'text-ok' : 'text-danger'}`} role="status">{verify.data.ok ? 'Intact — the stored bill matches its seal.' : 'WARNING: this bill no longer matches its seal. Tell the administrator.'}</p>}
      {verify.error && <p className="mt-3 text-sm text-danger">{(verify.error as Error).message}</p>}
      {b.offline && <p className="mt-3 rounded border border-line bg-paper p-3 text-sm text-muted">Made offline on a device (receipt {b.provisionalNo}){b.negativeStock ? ' — stock went below zero when this was sent; please check the stock count.' : '.'}</p>}
      {canReturn && returns.isError && <p className="mt-3 text-sm text-warn">Returns are not available now: {(returns.error as Error).message}</p>}
      {(returns.data?.notes.length ?? 0) > 0 && (
        <p className="mt-3 rounded border border-line bg-paper p-3 text-sm">{returns.data!.quote ? 'Some items came back: ' : 'Everything on this bill came back: '}
          {returns.data!.notes.map((n, i) => <span key={n._id}>{i > 0 && ', '}<Link to={`/invoices/${n._id}`} className="underline">{n.number}</Link> of {dateIST(n.finalizedAt)} ({formatINR(n.valuePaise)})</span>)}</p>)}
      {b.held && <p className="mt-3 rounded border border-line bg-paper p-3 text-sm text-muted">Finished at {formatINR(b.held.paidPaise)}, what the customer paid. By the rates of that time it came to {formatINR(b.held.pricedPaise)}; the difference is in the {b.held.paidPaise < b.held.pricedPaise ? 'discount' : 'discount or the making charge'}.</p>}
      {b.status === 'DRAFT' && b.offline && <p className="mt-3 rounded border border-warn bg-gold-wash p-3 text-sm text-warn">The customer has already paid for this bill. {internal ? <>To keep the price and the date of that sale, finish it from <Link to="/sync" className="underline">Sync</Link>. Finishing it here uses today's rates and date.</> : 'Ask the owner to finish it from the Sync page.'}</p>}

      <section className="mt-6 grid gap-4 sm:grid-cols-2">
        <div className="rounded-lg border border-line bg-paper p-4 text-sm"><div className="text-muted">Customer</div><div className="font-medium">{v?.customer?.name ?? '—'}</div><div className="text-muted">{v?.customer?.mobile}</div>{v?.customer?.address && <div className="text-muted">{v.customer.address}</div>}{v?.customer?.pan && <div className="text-muted">PAN {v.customer.pan}</div>}{v?.customer?.gstin && <div className="text-muted">GSTIN {v.customer.gstin}</div>}</div>
        <div className="rounded-lg border border-line bg-paper p-4 text-sm"><div className="text-muted">{back ? 'Value returned' : 'Net payable'}</div><div className="font-display text-3xl text-gold-deep">{formatINR(back ? creditValue(b) : t.finalPayable)}</div>{b.duePaise > 0 && <div className="text-warn">{formatINR(b.duePaise)} left as customer due</div>}{b.advancePaise > 0 && <div className="text-muted">{formatINR(b.advancePaise)} paid from advance</div>}</div>
      </section>

      <div className="mt-6 overflow-x-auto rounded-lg border border-line bg-paper">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-line text-left text-muted"><th className="p-3 font-medium">Item</th><th className="p-3 text-right font-medium">Rate /g</th><th className="p-3 text-right font-medium">Making</th><th className="p-3 text-right font-medium">Qty</th><th className="p-3 text-right font-medium">Amount</th></tr></thead>
          <tbody>{(b.lines ?? []).map((l: any) => (
            <tr key={String(l.productId)} className="border-b border-line last:border-0"><td className="p-3">{l.photo && <img src={l.photo} alt="" className="float-left mr-3 h-12 w-12 rounded border border-line object-cover" />}<div className="font-medium">{l.name}</div>{l.newItem && <div className="text-xs text-gold-deep">typed on this bill</div>}<div className="text-xs text-muted">{l.sku}{l.karat ? ` · ${l.karat}K` : ''} · net {grams(l.netMg)}</div>{l.diamond?.summary && <div className="text-xs text-muted">Stones: {l.diamond.summary}</div>}{l.huids?.length > 0 && <div className="text-xs font-medium">HUID: {l.huids.join(', ')}</div>}</td>
              <td className="p-3 text-right">{l.ratePerGramPaise ? <><Money paise={l.ratePerGramPaise} />{rateNote(b, l) && <div className="text-xs text-gold-deep">{rateNote(b, l)}</div>}</> : <span className="text-muted">—</span>}</td>
              <td className="p-3 text-right"><Money paise={l.making} /><div className="text-xs text-muted">{makingHow(l)}</div></td>
              <td className="p-3 text-right num">{l.qty}{backOf(l) > 0 && <div className="text-xs text-danger">{backOf(l)} returned</div>}</td><td className="p-3 text-right"><Money paise={l.metalValue + l.stoneValue + l.making} /></td></tr>))}</tbody>
        </table>
      </div>

      <dl className="ml-auto mt-4 max-w-xs space-y-1 text-sm">
        <Row k="Jewellery" v={t.jewellery} /><Row k="Making charges" v={t.making} />
        {t.discountAppliedPaise ? <Row k="Discount" v={-t.discountAppliedPaise} /> : null}
        {b.taxMode !== 'NON_GST' && <Row k="GST" v={t.gst} />}
        {back ? null : <>
        {t.goldExchange ? <Row k="Old gold" v={-t.goldExchange} /> : null}{t.silverExchange ? <Row k="Old silver" v={-t.silverExchange} /> : null}
        {t.dairy ? <Row k="Dairy savings" v={-t.dairy} /> : null}
        {b.loyalty?.points ? <Row k={`Loyalty points (${b.loyalty.points})`} v={-b.loyalty.valuePaise} /> : null}
        {(b.gold ?? []).map((g: any) => <Row key={g.entitlementId} k={`Gold ${grams(g.goldMg)} ${g.karat}K @ ${formatINR(g.invoiceRatePaise)}/g (locked ${formatINR(g.lockedRatePaise)})`} v={-g.valuePaise} />)}
        {t.roundOff ? <Row k="Round off" v={t.roundOff} /> : null}
        <div className="flex justify-between border-t border-line pt-1 font-semibold"><dt>Net payable</dt><dd><Money paise={t.finalPayable} strong /></dd></div></>}
        {back && <>
          <div className="flex justify-between border-t border-line pt-1 font-semibold"><dt>Value returned</dt><dd><Money paise={creditValue(b)} strong /></dd></div>
          {back.refundPaise > 0 && <Row k="Paid back" v={back.refundPaise} />}{back.advancePaise > 0 && <Row k="Kept as advance" v={back.advancePaise} />}{back.duePaise > 0 && <Row k="Taken off the due" v={back.duePaise} />}
          {back.points > 0 && <Row k={`Loyalty points given back (${back.points})`} v={back.pointsValuePaise} />}</>}
      </dl>

      {(b.payments?.length ?? 0) > 0 && (
        <section className="mt-6"><h2 className="font-medium">{b.type === 'CREDIT_NOTE' ? 'Refunded by' : 'Paid by'}</h2>
          <ul className="mt-1 max-w-xs text-sm">{b.payments.map((p: any, n: number) => <li key={n} className="flex justify-between border-b border-line py-1"><span>{payModeLabel(p.mode)}{p.ref ? ` · ${p.ref}` : ''}</span><Money paise={Math.abs(p.amountPaise)} /></li>)}</ul></section>)}

      {internal && (b.exchanges?.length ?? 0) > 0 && (
        <section className="mt-6"><h2 className="font-medium">Old metal taken <span className="text-xs font-normal text-muted">(not shown to the customer)</span></h2>
          <div className="mt-1 overflow-x-auto rounded-lg border border-line bg-paper"><table className="w-full text-sm">
            <thead><tr className="border-b border-line text-left text-muted"><th className="p-2 font-medium">Metal</th><th className="p-2 text-right font-medium">Gross</th><th className="p-2 text-right font-medium">Less</th><th className="p-2 text-right font-medium">Net</th><th className="p-2 text-right font-medium">Purity</th><th className="p-2 text-right font-medium">Fine</th><th className="p-2 text-right font-medium">Rate /g</th><th className="p-2 text-right font-medium">Value</th></tr></thead>
            <tbody>{b.exchanges.map((e: any, n: number) => <tr key={n} className="border-b border-line last:border-0"><td className="p-2">{e.metal === 'GOLD' ? 'Gold' : 'Silver'}</td><td className="p-2 text-right num">{grams(e.grossMg)}</td><td className="p-2 text-right num">{grams(e.lessMg)}</td><td className="p-2 text-right num">{grams(e.netMg)}</td><td className="p-2 text-right num">{e.purityPct}%</td><td className="p-2 text-right num">{grams(e.fineMg)}</td><td className="p-2 text-right"><Money paise={e.ratePerGramPaise} /></td><td className="p-2 text-right"><Money paise={e.valuePaise} /></td></tr>)}</tbody></table></div></section>)}

      {dialog === 'credit' && returns.data?.quote && <ReturnDialog bill={b} start={returns.data} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog === 'finalize' && <FinalizeDialog bill={b} role={role} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog === 'cancel' && (
        <Modal title="Cancel this draft" onClose={() => setDialog(null)}>
          <Input autoFocus placeholder="Reason" value={note} onChange={e => setNote(e.target.value)} />
          <CancelButton id={id!} reason={note} onDone={refresh} />
        </Modal>)}
    </div>
  );
}

/** Which rate was applied to a line is frozen on the bill: 'edited by hand' when a user typed it, 'branch rate' for a branch override. */
const rateNote = (b: any, l: any) => {
  const r = b.rates?.[l.metal === 'GOLD' ? `GOLD_${l.karat}K` : 'SILVER'];
  return r?.source === 'MANUAL' ? 'edited on this bill' : r?.source === 'BRANCH' ? 'branch rate' : '';
};
const makingHow = (l: any) => l.makingType === 'PER_GRAM' ? `${formatINR(l.makingValue)}/g` : l.makingType === 'PERCENT' ? `${(l.makingValue / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}%` : l.makingType === 'FLAT' ? 'fixed' : '';

const Row = ({ k, v }: { k: string; v: number }) => <div className="flex justify-between"><dt className="text-muted">{k}</dt><dd><Money paise={v} /></dd></div>;

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="max-h-[90vh] w-full max-w-md space-y-4 overflow-y-auto rounded-lg border border-line bg-paper p-6">
        <div className="flex items-center justify-between"><h2 className="font-display text-xl">{title}</h2><button onClick={onClose} aria-label="Close" className="rounded p-1 hover:bg-gold-wash">✕</button></div>
        {children}
      </div>
    </div>);
}

function CancelButton({ id, reason, onDone }: { id: string; reason: string; onDone: () => void }) {
  const m = useMutation({ mutationFn: () => api(`/pos/invoices/${id}/cancel`, { body: { reason } }), onSuccess: onDone });
  return <>{m.error && <p className="text-sm text-danger">{(m.error as Error).message}</p>}<Button variant="danger" disabled={reason.trim().length < 3} busy={m.isPending} onClick={() => m.mutate()}>Cancel the draft</Button></>;
}

/** Finish a draft — for example one the server held back after an offline sync. */
function FinalizeDialog({ bill, role, onClose, onDone }: { bill: any; role: string; onClose: () => void; onDone: () => void }) {
  const { data: branches } = useBranches();
  const toCollect = bill.totals.finalPayable - (bill.advancePaise ?? 0);
  const [rows, setRows] = useState<PayRow[]>([{ mode: 'UPI', text: (toCollect / 100).toFixed(2) }]), [due, setDue] = useState(false);
  const paid = rows.reduce((s, r) => s + paise(r), 0), left = toCollect - paid;
  const m = useMutation({ mutationFn: () => api(`/pos/invoices/${bill._id}/finalize`, { body: { payments: payRows(rows), ...(due && { allowDue: true }) } }), onSuccess: onDone });
  const reprice = useMutation({ mutationFn: () => api(`/pos/invoices/${bill._id}`, { method: 'PATCH', body: { lines: bill.lines.map((l: any) => ({ productId: String(l.productId), qty: l.qty, ...(l.huids?.length && { huids: l.huids }), ...(l.makingType !== undefined && { makingType: l.makingType, makingValue: l.makingValue }) })) } }), onSuccess: onDone });
  const changed = (m.error as any)?.code === 'PRICE_CHANGED';
  return (
    <Modal title="Finish this bill" onClose={onClose}>
      <div className="flex justify-between text-sm"><span className="text-muted">Net payable</span><b>{formatINR(bill.totals.finalPayable)}</b></div>
      {bill.advancePaise > 0 && <div className="flex justify-between text-sm"><span className="text-muted">Paid from advance</span><span>{formatINR(bill.advancePaise)}</span></div>}
      <PaymentPanel rows={rows} onChange={setRows} payable={toCollect} upi={branches?.find(x => x._id === bill.branchId)?.upi} />
      {role !== 'STAFF' && left > 0 && <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={due} onChange={e => setDue(e.target.checked)} />Leave {formatINR(left)} as customer due</label>}
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      {changed && <Button onClick={() => reprice.mutate()} busy={reprice.isPending}>Re-price the draft with today’s rates</Button>}
      <Button variant="primary" className="w-full" disabled={left !== 0 && !(due && left > 0)} busy={m.isPending} onClick={() => m.mutate()}>Finish bill</Button>
    </Modal>);
}
