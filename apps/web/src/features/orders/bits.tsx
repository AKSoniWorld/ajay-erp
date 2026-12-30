import { ORDER_STATUS_LABEL, OrderItem, OrderStatus, orderDays, orderMetalText } from '@ajay/shared';
import { useState } from 'react';
import { dateIST, grams, todayIST } from '@/lib/format';
import { Modal } from '@/components/ui/Modal';

const COLOR: Record<OrderStatus, string> = { NEW: 'bg-canvas text-ink', WITH_KARIGAR: 'bg-gold-wash text-gold-deep', READY: 'bg-ok text-white', BILLED: 'bg-canvas text-muted', CANCELLED: 'bg-canvas text-muted line-through' };
export const StatusTag = ({ status }: { status: OrderStatus }) => <span className={`inline-block whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium ${COLOR[status]}`}>{ORDER_STATUS_LABEL[status]}</span>;

/** 10 Jan 2027, in 12 days. Red when it is late and still not ready. */
export function Delivery({ day, status }: { day: string; status: OrderStatus }) {
  const today = todayIST(), open = status === 'NEW' || status === 'WITH_KARIGAR' || status === 'READY', late = day < today && open;
  return <span className={late && status !== 'READY' ? 'font-medium text-danger' : ''}>{dateIST(`${day}T00:00:00+05:30`)}{open && <>, {orderDays(day, today)}</>}</span>;
}

/** 22K gold, about 10.000 g, 2 pieces */
export const itemLine = (i: OrderItem) => [orderMetalText(i), i.weightMg && `about ${grams(i.weightMg)}`, i.pieces > 1 && `${i.pieces} pieces`].filter(Boolean).join(', ');

/** Small pictures; a touch shows one large. */
export function Pictures({ photos, title }: { photos: string[]; title: string }) {
  const [n, setN] = useState<number | null>(null);
  if (!photos.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {photos.map((u, i) => <button key={u} type="button" aria-label={`${title} ${i + 1}, large`} onClick={() => setN(i)}><img src={u} alt="" className="h-20 w-20 rounded border border-line object-cover" /></button>)}
      {n !== null && <Modal title={photos.length > 1 ? `${title} ${n + 1} of ${photos.length}` : title} onClose={() => setN(null)}>
        <img src={photos[n]} alt="" className="mx-auto max-h-[65vh] rounded" />
        {photos.length > 1 && <button type="button" className="w-full rounded border border-line py-2 text-sm" onClick={() => setN((n + 1) % photos.length)}>Next</button>}</Modal>}
    </div>);
}
