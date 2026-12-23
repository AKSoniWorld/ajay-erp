import type { ReturnSettlement, ReturnableItem } from '@ajay/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { formatINR, rupeesToPaise } from '@/lib/format';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { UnsureWindow } from '@/components/ui/UnsureEntry';
import { PaymentPanel, paise, payRows } from '@/features/pos/PaymentPanel';
import { PayRow, num } from '@/features/pos/types';
import { useSaveOnce } from '@/offline/saveOnce';

export interface ReturnNote { _id: string; number: string; finalizedAt: string; valuePaise: number }
export interface ReturnQuote { items: ReturnableItem[]; notes: ReturnNote[]; quote: null | {
  lines: { productId: string; name: string; qty: number; huids?: string[]; amountPaise: number }[]; taxablePaise: number; gstPaise: number; discountPaise: number; valuePaise: number; moneyPaise: number;
  pointsBack: number; pointsValuePaise: number; billDuePaise: number; customerDuePaise: number; paidPaise: number; suggested: ReturnSettlement } }
type Pick = { qty: number; huids: string[] };
const rupees = (p: number) => (p ? (p / 100).toFixed(2) : '');

/** Which pieces came back: nothing is asked when all that is left comes back, or when none has a HUID. */
const needsHuid = (i: ReturnableItem, p?: Pick) => !!p && p.qty > 0 && p.qty < i.qtyLeft && i.huidsLeft.length > 0;
const huidOk = (i: ReturnableItem, p?: Pick) => !needsHuid(i, p) || (p!.huids.length <= p!.qty && p!.qty - p!.huids.length <= i.qtyLeft - i.huidsLeft.length);

/** Takes all or some items of a finished bill back. The server works out what they are worth from the bill itself. */
export function ReturnDialog({ bill, start, onClose, onDone }: { bill: any; start: ReturnQuote; onClose: () => void; onDone: () => void }) {
  const items = start.items.filter(i => i.qtyLeft > 0), one = items.length === 1 && items[0].qtyLeft === 1;
  const [picks, setPicks] = useState<Record<string, Pick>>(one ? { [items[0].productId]: { qty: 1, huids: [] } } : {});
  const set = (id: string, p: Partial<Pick>) => setPicks(all => ({ ...all, [id]: { ...(all[id] ?? { qty: 0, huids: [] }), ...p } }));
  const lines = useMemo(() => items.flatMap(i => { const p = picks[i.productId]; return p?.qty ? [{ productId: i.productId, qty: p.qty, ...(needsHuid(i, p) && p.huids.length && { huids: p.huids }) }] : []; }), [picks]);      // eslint-disable-line react-hooks/exhaustive-deps
  const ready = lines.length > 0 && items.every(i => huidOk(i, picks[i.productId]));
  const q = useQuery({ queryKey: ['return-quote', bill._id, lines], queryFn: () => api<ReturnQuote>(`/pos/invoices/${bill._id}/return-quote`, { body: { lines } }), enabled: ready, retry: false, placeholderData: keepPreviousData, staleTime: 0, gcTime: 0 });
  const quote = ready ? q.data?.quote : null;

  const [due, setDue] = useState(''), [advance, setAdvance] = useState(''), [rows, setRows] = useState<PayRow[]>([{ mode: 'CASH', text: '' }]), [reason, setReason] = useState('');
  const suggestion = quote ? JSON.stringify([quote.moneyPaise, quote.suggested]) : '';
  useEffect(() => { if (quote) { setDue(rupees(quote.suggested.duePaise)); setAdvance(rupees(quote.suggested.advancePaise)); setRows(r => [{ mode: r[0].mode, text: rupees(quote.suggested.refundPaise) }]); } }, [suggestion]);    // eslint-disable-line react-hooks/exhaustive-deps
  const money = quote?.moneyPaise ?? 0, dueP = rupeesToPaise(num(due)), advP = rupeesToPaise(num(advance)), toRefund = money - dueP - advP, refunded = rows.reduce((s, r) => s + paise(r), 0);
  useEffect(() => { setRows(r => (r.length === 1 ? [{ ...r[0], text: toRefund > 0 ? rupees(toRefund) : '' }] : r)); }, [toRefund]);

  const itemsPaise = quote?.lines.reduce((s, l) => s + l.amountPaise, 0) ?? 0, roundOff = quote ? Math.round(quote.valuePaise - quote.taxablePaise - quote.gstPaise) : 0, leastDue = Math.min(money, quote?.billDuePaise ?? 0);
  const problem = !quote ? '' : dueP > quote.customerDuePaise ? `The customer owes only ${formatINR(quote.customerDuePaise)}.` : dueP < leastDue ? `${formatINR(quote.billDuePaise)} of this bill is still unpaid, so at least ${formatINR(leastDue)} comes off the due.`
    : toRefund < 0 ? `That is ${formatINR(-toRefund)} more than the goods are worth.` : refunded !== toRefund ? `${formatINR(Math.abs(toRefund - refunded))} ${refunded < toRefund ? 'is not given back yet' : 'too much is paid back'}.` : '';
  const m = useSaveOnce({
    path: `/pos/invoices/${bill._id}/credit-note`,
    body: () => ({ reason: reason.trim(), lines, refunds: payRows(rows), ...(advP > 0 && { advancePaise: advP }), ...(dueP > 0 && { duePaise: dueP }) }),
    text: () => `Return on bill ${bill.number}: ${lines.reduce((n, l) => n + l.qty, 0)} piece(s), ${formatINR(quote?.valuePaise ?? 0)}`,
    onSuccess: onDone,
  });
  if (m.unsure) return <UnsureWindow title="Return items" u={m.unsure} onClose={onClose} />;
  return (
    <Modal title={`Return items of ${bill.number}`} onClose={onClose}>
      <p className="text-sm text-muted">The items go back into this branch's stock and a credit note is issued. Their value is taken from this bill, with its rate, discount and GST.</p>
      <ul className="space-y-3">{items.map(i => {
        const p = picks[i.productId] ?? { qty: 0, huids: [] };
        return (
          <li key={i.productId} className="rounded border border-line p-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <div><div className="font-medium">{i.name}</div><div className="text-xs text-muted">{i.sku} · {i.qtyLeft} of {i.qtySold} with the customer</div></div>
              <div className="flex items-center gap-1">
                <button type="button" aria-label={`Fewer ${i.name}`} disabled={p.qty <= 0} onClick={() => set(i.productId, { qty: p.qty - 1, huids: [] })} className="h-8 w-8 rounded border border-line hover:border-gold disabled:opacity-40">−</button>
                <span className="num w-8 text-center" aria-label={`${i.name} coming back`}>{p.qty}</span>
                <button type="button" aria-label={`More ${i.name}`} disabled={p.qty >= i.qtyLeft} onClick={() => set(i.productId, { qty: p.qty + 1 })} className="h-8 w-8 rounded border border-line hover:border-gold disabled:opacity-40">+</button>
              </div>
            </div>
            {needsHuid(i, p) && (
              <div className="mt-2"><div className="text-xs text-muted">Which HUID came back?</div>
                <div className="mt-1 flex flex-wrap gap-3">{i.huidsLeft.map(h => <label key={h} className="flex items-center gap-1"><input type="checkbox" checked={p.huids.includes(h)} disabled={!p.huids.includes(h) && p.huids.length >= p.qty} onChange={e => set(i.productId, { huids: e.target.checked ? [...p.huids, h] : p.huids.filter(x => x !== h) })} />{h}</label>)}</div></div>)}
          </li>);
      })}</ul>
      {!one && <button type="button" className="text-sm text-gold-deep underline" onClick={() => setPicks(Object.fromEntries(items.map(i => [i.productId, { qty: i.qtyLeft, huids: [] }])))}>Everything came back</button>}
      {q.error && ready && <p className="text-sm text-danger" role="alert">{(q.error as Error).message}</p>}

      {quote && (
        <>
          <dl className="space-y-1 border-t border-line pt-3 text-sm">
            <Line k="Items" v={itemsPaise} />
            {quote.discountPaise > 0 && <Line k={`Less their share of the discount${quote.gstPaise ? ', without GST' : ''}`} v={quote.taxablePaise - itemsPaise} />}
            {quote.gstPaise > 0 && <Line k="GST on them" v={quote.gstPaise} />}
            {roundOff !== 0 && <Line k="Round off" v={roundOff} />}
            {quote.pointsBack > 0 && <Line k={`Goes back as ${quote.pointsBack} loyalty points`} v={quote.pointsValuePaise} />}
            <div className="flex justify-between border-t border-line pt-1 text-base font-semibold"><dt>To give back</dt><dd>{formatINR(money)}</dd></div>
          </dl>
          {(bill.exchanges?.length > 0 || bill.dairy?.length > 0 || bill.gold?.length > 0 || bill.metalAccount?.fineMg > 0) && <p className="text-xs text-muted">Old metal, dairy savings or gold used on this bill stay as they are. Their value is part of this amount and is given back as money or kept as advance.</p>}
          {quote.customerDuePaise > 0 && <Field label="Take off what the customer owes (₹)" hint={`Owes ${formatINR(quote.customerDuePaise)}${quote.billDuePaise ? `, of which ${formatINR(quote.billDuePaise)} is from this bill` : ''}`}><Input inputMode="decimal" value={due} onChange={e => setDue(e.target.value)} /></Field>}
          <Field label="Keep as advance for the next bill (₹)" hint="For an exchange: make the new bill afterwards and use this advance on it."><Input inputMode="decimal" value={advance} onChange={e => setAdvance(e.target.value)} /></Field>
          {toRefund > 0 && <PaymentPanel title="Pay back" rows={rows} onChange={setRows} payable={toRefund} />}
          <Field label="Reason"><Input value={reason} onChange={e => setReason(e.target.value)} placeholder="Why it came back" /></Field>
          {problem && <p className="text-sm text-warn" role="status">{problem}</p>}
        </>)}
      {m.error && <p className="text-sm text-danger" role="alert">{m.error.message}</p>}
      <Button variant="danger" className="w-full" busy={m.isPending} disabled={!quote || q.isFetching || !!problem || reason.trim().length < 3} onClick={() => m.mutate()}>Take the items back</Button>
    </Modal>);
}
const Line = ({ k, v }: { k: string; v: number }) => <div className="flex justify-between"><dt className="text-muted">{k}</dt><dd>{formatINR(v)}</dd></div>;
