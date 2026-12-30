import type { OrderStatus } from '@ajay/shared';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/format';
import { useActiveBranch, useDebounced } from '@/lib/hooks';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { OrderForm } from './OrderForm';
import { OrderWindow } from './OrderWindow';
import { Delivery, StatusTag, itemLine } from './bits';

const TABS = [['OPEN', 'Open'], ['READY', 'Ready'], ['BILLED', 'Billed'], ['CANCELLED', 'Cancelled']] as const;

/** Custom orders: jewellery made for one customer, from the order to the bill. /orders?open=<id> opens one of them, /orders?find=<text> searches. */
export function OrdersPage() {
  const branch = useActiveBranch(), qc = useQueryClient(), [params, setParams] = useSearchParams(), openId: string = params.get('open') ?? '';
  const [tab, setTab] = useState<string>('OPEN'), [q, setQ] = useState<string>(params.get('find') ?? ''), [page, setPage] = useState(1), [adding, setAdding] = useState(false), dq = useDebounced(q.trim());
  const list = useQuery({ queryKey: ['orders', branch?._id, tab, dq, page], enabled: !!branch, placeholderData: keepPreviousData,
    queryFn: () => api<any>('/orders', { query: { branchId: branch!._id, status: dq ? undefined : tab, q: dq || undefined, page, limit: 20 } }) });      // a search looks through all of them
  const open = (id: string) => setParams(new URLSearchParams(id ? { open: id } : ''), { replace: !id });
  const items: any[] = list.data?.items ?? [], c = list.data?.counts, n: Record<string, number> = c ? { OPEN: c.NEW + c.WITH_KARIGAR + c.READY, READY: c.READY, BILLED: c.BILLED, CANCELLED: c.CANCELLED } : {}, pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / 20));
  return (
    <div className="mx-auto max-w-4xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="font-display text-2xl">Custom orders</h1><p className="text-sm text-muted">Jewellery made for one customer: take the order, give it to a karigar, and make the bill when it is ready.</p></div>
        <Button variant="primary" onClick={() => setAdding(true)}>New order</Button></div>
      <Input className="mt-4 max-w-xs" placeholder="Order number, customer, mobile or item" aria-label="Search orders" value={q} onChange={e => { setQ(e.target.value); setPage(1); }} />
      {!dq && <div className="mt-4 flex gap-1 border-b border-line" role="tablist">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => { setTab(k); setPage(1); }} className={`border-b-2 px-4 py-2 text-sm ${tab === k ? 'border-gold font-medium' : 'border-transparent text-muted'}`}>{l}{n[k] ? ` ${n[k]}` : ''}</button>)}</div>}
      {!dq && tab === 'OPEN' && c?.late > 0 && <p className="mt-3 text-sm text-danger">{c.late === 1 ? 'One order is' : `${c.late} orders are`} late and not ready yet.</p>}
      <ul className="mt-4 divide-y divide-line rounded-lg border border-line bg-paper">
        {items.map(o => (
          <li key={o._id}><button type="button" onClick={() => open(o._id)} className="flex w-full items-start gap-3 p-3 text-left hover:bg-gold-wash">
            {o.designs[0] ? <img src={o.done?.photo ?? o.designs[0]} alt="" className="h-16 w-16 flex-none rounded border border-line object-cover" /> : <span className="flex h-16 w-16 flex-none items-center justify-center rounded border border-line text-center text-[11px] text-muted">no design</span>}
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-medium">{o.item.name}</span><StatusTag status={o.status as OrderStatus} /></span>
              <span className="block text-sm">{o.customer?.name} <span className="text-muted">{o.customer?.mobile}</span></span>
              <span className="block text-xs text-muted">{itemLine(o.item)}{o.karigar && o.status === 'WITH_KARIGAR' && `, ${o.karigar}`}</span>
              <span className="block text-xs text-muted"><Delivery day={o.deliveryDate} status={o.status} />{o.advancePaise > 0 && <>, advance {formatINR(o.advancePaise, { decimals: false })}</>}</span>
              <span className="block text-xs text-muted">{o.orderNo}{o.invoiceNumber && `, bill ${o.invoiceNumber}`}</span>
            </span></button></li>))}
        {list.data && items.length === 0 && <li className="p-8 text-center text-sm text-muted">{dq ? 'Nothing found.' : tab === 'OPEN' ? 'No open orders.' : tab === 'READY' ? 'No order is waiting for its customer.' : 'None yet.'}</li>}
        {list.error && <li className="p-4 text-sm text-danger" role="alert">{(list.error as Error).message}</li>}
      </ul>
      {pages > 1 && <div className="mt-3 flex items-center justify-end gap-2 text-sm text-muted"><Button disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</Button>Page {page} of {pages}<Button disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Next</Button></div>}
      {adding && <OrderForm onClose={() => setAdding(false)} onSaved={o => { setAdding(false); for (const k of ['orders', 'customers-list', 'cust-account', 'daybook', 'karigar-jobs']) qc.invalidateQueries({ queryKey: [k] }); open(o._id); }} />}
      {openId && <OrderWindow id={openId} onClose={() => open('')} />}
    </div>);
}
