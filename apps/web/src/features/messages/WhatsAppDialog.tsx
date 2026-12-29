import { useState } from 'react';
import { whatsappLink, whatsappNumber } from '@ajay/shared';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { phone } from '@/lib/phone';

/** Opens WhatsApp with the message ready. The shop's own WhatsApp sends it; nothing goes through our server. */
export function WhatsAppDialog({ customer, initialText, hint, onClose }: { customer: { name?: string; mobile?: string; smsOptOut?: boolean }; initialText: string; hint?: string; onClose: () => void }) {
  const [text, setText] = useState(initialText), link = whatsappLink(customer.mobile, text);
  return (
    <Modal title={`WhatsApp ${customer.name ?? ''}`.trim()} onClose={onClose}>
      {customer.smsOptOut && <p className="text-sm text-warn">This customer has asked not to receive messages from the shop.</p>}
      <p className="text-sm text-muted">{whatsappNumber(customer.mobile) ? `+${whatsappNumber(customer.mobile)}` : 'This customer has no valid mobile number.'}</p>
      <textarea className="w-full rounded border border-line bg-surface px-3 py-2 text-sm" rows={5} maxLength={1000} value={text} onChange={e => setText(e.target.value)} />
      {hint && <p className="text-xs text-muted">{hint}</p>}
      <p className="text-xs text-muted">This opens WhatsApp with the message ready; you press Send there. Files cannot be attached automatically.</p>
      <Button variant="primary" className="w-full" disabled={!link || !text.trim() || !!customer.smsOptOut} onClick={() => { if (phone) location.assign(link!); else window.open(link!, '_blank', 'noopener'); onClose(); }}>Open WhatsApp</Button>
    </Modal>);
}
