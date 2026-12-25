import { describe, expect, it } from '@jest/globals';
import { billMessage, dueMessage, whatsappLink, whatsappNumber } from '@ajay/shared';

describe('WhatsApp links', () => {
  it('normalises Indian mobiles and rejects the rest', () => {
    expect(whatsappNumber('98765 43210')).toBe('919876543210'); expect(whatsappNumber('+91-9876543210')).toBe('919876543210'); expect(whatsappNumber('919876543210')).toBe('919876543210');
    for (const bad of ['12345', '0123456789', '', undefined, null, '5876543210']) expect(whatsappNumber(bad as any)).toBeNull();
  });
  it('builds a wa.me link with the text encoded, and none for a bad number', () => {
    expect(whatsappLink('9876543210', 'Hi & bye')).toBe('https://wa.me/919876543210?text=Hi%20%26%20bye'); expect(whatsappLink('123', 'x')).toBeNull();
  });
  it('writes the bill and due messages', () => {
    expect(billMessage({ name: 'Ravi', billNo: 'RN/0001', payablePaise: 123456 })).toBe('Dear Ravi, thank you for shopping at Ajay Jewellers. Your bill RN/0001 for Rs. 1,234.56 is ready. Your bill is attached.');
    expect(dueMessage({ name: 'Ravi', duePaise: 50000 })).toContain('Rs. 500.00 is pending');
  });
});
