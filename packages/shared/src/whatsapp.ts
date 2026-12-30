/** WhatsApp "click to send" helpers. They only build a link: the shop's own WhatsApp opens with the message ready, and a person presses Send. */
export const DEFAULT_SHOP_NAME = 'Ajay Jewellers';

/** 10-digit Indian mobile (or with 91 / +91) → 91XXXXXXXXXX; anything else is not a usable number. */
export function whatsappNumber(mobile?: string | null): string | null {
  const d = (mobile ?? '').replace(/\D/g, '');
  return /^[6-9]\d{9}$/.test(d) ? `91${d}` : /^91[6-9]\d{9}$/.test(d) ? d : null;
}

export function whatsappLink(mobile: string | null | undefined, text: string): string | null {
  const n = whatsappNumber(mobile);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text.slice(0, 1500))}` : null;
}

const rupees = (paise: number) => `Rs. ${(Math.abs(paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function billMessage(o: { name?: string; billNo?: string; payablePaise: number; shop?: string }): string {
  return `Dear ${o.name || 'Customer'}, thank you for shopping at ${o.shop ?? DEFAULT_SHOP_NAME}. Your bill ${o.billNo ?? ''} for ${rupees(o.payablePaise)} is ready. Your bill is attached.`.replace(/\s+/g, ' ').replace(' .', '.');
}
export function orderReadyMessage(o: { name?: string; orderNo: string; item: string; shop?: string }): string {
  return `Dear ${o.name || 'Customer'}, your order ${o.orderNo} (${o.item}) is ready at ${o.shop ?? DEFAULT_SHOP_NAME}. Please visit us to collect it. Thank you.`;
}
export function dueMessage(o: { name?: string; duePaise: number; shop?: string }): string {
  return `Dear ${o.name || 'Customer'}, ${rupees(o.duePaise)} is pending at ${o.shop ?? DEFAULT_SHOP_NAME}. Kindly pay at your earliest convenience. Thank you.`;
}
