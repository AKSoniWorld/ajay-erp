import { PAY_MODES, PAY_MODE_LABEL, UpiAccount, upiLink } from '@ajay/shared';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { formatINR } from '@/lib/format';

/** The ways to pay, for a <select>. */
export const PayModeOptions = () => <>{PAY_MODES.map(m => <option key={m} value={m}>{PAY_MODE_LABEL[m]}</option>)}</>;
export const refHint = (mode: string) => (mode === 'BANK' ? 'Cheque number or UTR' : mode === 'UPI' ? 'UPI reference' : mode === 'CARD' ? 'Card slip number' : 'Reference');

/** QR of the branch's own UPI ID with the exact amount in it. The customer's UPI app opens with everything filled in. */
export function UpiQr({ upi, amountPaise, note }: { upi?: UpiAccount | null; amountPaise: number; note?: string }) {
  const [open, setOpen] = useState(false), [img, setImg] = useState(''), link = upi && amountPaise > 0 ? upiLink(upi, amountPaise, note) : '';
  useEffect(() => { let on = true; setImg(''); if (open && link) QRCode.toDataURL(link, { margin: 1, width: 240 }).then((u: string) => { if (on) setImg(u); }).catch(() => undefined); return () => { on = false; }; }, [open, link]);
  if (!upi || !link) return null;
  return (
    <div className="mt-2 text-sm">
      <button type="button" className="text-gold-deep underline" onClick={() => setOpen(o => !o)}>{open ? 'Hide the QR' : `Show UPI QR for ${formatINR(amountPaise)}`}</button>
      {open && <div className="mt-2 rounded border border-line bg-white p-3 text-center text-black">
        {img && <img src={img} alt={`UPI QR for ${formatINR(amountPaise)}`} className="mx-auto h-48 w-48" />}
        <div className="font-semibold">{formatINR(amountPaise)}</div><div className="text-xs">{upi.name ? `${upi.name} · ` : ''}{upi.id}</div>
        <div className="mt-1 text-xs">Check in your own UPI app that the money has arrived. The ERP cannot see it.</div></div>}
    </div>);
}
