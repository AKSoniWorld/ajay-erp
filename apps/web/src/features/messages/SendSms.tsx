import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

/** One SMS to one customer. */
export function SendSmsDialog({ customer, onClose }: { customer: { _id: string; name: string; mobile?: string; smsOptOut?: boolean }; onClose: () => void }) {
  const [body, setBody] = useState('');
  const m = useMutation({ mutationFn: () => api<any>('/messages/send', { body: { customerId: customer._id, body } }) });
  const r = m.data;
  return (
    <Modal title={`SMS to ${customer.name}`} onClose={onClose}>
      {customer.smsOptOut && <p className="text-sm text-warn">This customer has asked not to receive SMS. The message will not be sent.</p>}
      <p className="text-sm text-muted">{customer.mobile}</p>
      <textarea className="w-full rounded border border-line bg-surface px-3 py-2 text-sm" rows={4} maxLength={320} value={body} onChange={e => setBody(e.target.value)} placeholder="Type your message" />
      <div className="text-xs text-muted">{body.length} / 320 characters</div>
      {r && <p className="text-sm" role="status">{r.status === 'SENT' ? 'Sent.' : r.status === 'SKIPPED' ? `Not sent: ${r.error}` : 'Saved. It will be sent as soon as the SMS gateway is available (see Messages).'}</p>}
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={body.trim().length < 3 || !!r} onClick={() => m.mutate()}>Send</Button>
    </Modal>);
}
