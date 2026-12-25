import { beforeAll, describe, expect, it } from '@jest/globals';

let buildInvoiceDoc: any, calculate: any, toCustomerInvoice: any;
beforeAll(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  ({ buildInvoiceDoc } = await import('../src/modules/print/docs'));
  ({ calculate, toCustomerInvoice } = await import('../src/engines/pricing.engine'));
});

describe('invoice shows HUID and loyalty points', () => {
  const lines = [{ name: 'Gold Chain', sku: 'G-000001', metalValue: 7_000_000, making: 500_000, hsn: '7113', qty: 2, karat: 22, grossMg: 10_500, netMg: 10_000, ratePerGramPaise: 700_000, huids: ['AB12CD', 'XY99ZZ'] }];
  const view = (extra: any = {}) => {
    const r = calculate({ lines, ...extra.calc });
    return { ...toCustomerInvoice(r, lines, { customer: 'Anita' }, { loyalty: extra.loyalty }), document: { number: 'RNC1-2627-000001', type: 'SALE', status: 'FINAL', date: new Date('2026-10-26T06:00:00Z') }, branch: { name: 'Main', state: 'Jharkhand' }, customer: { name: 'Anita' } };
  };
  const text = (d: any) => JSON.stringify(d);
  it('prints each piece\'s HUID under the item', () => {
    const t = text(buildInvoiceDoc(view(), { paper: 'A4' } as any));
    expect(t).toContain('HUID: AB12CD, XY99ZZ');
  });
  it('shows the points used as a deduction and carries the points earned', () => {
    const v: any = view({ calc: { loyaltyAdjustment: 500_00 }, loyalty: { redeemedPoints: 500, earnedPoints: 750 } });
    expect(v).toMatchObject({ loyaltyAdjustment: 500_00, loyaltyRedeemedPoints: 500, loyaltyEarnedPoints: 750 });
    expect(text(buildInvoiceDoc(v, { paper: 'A5' } as any))).toContain('Loyalty points (500)');
  });
  it('a bill from before these features prints exactly as before', () => {
    const v: any = view(); expect(v.huids).toBeUndefined(); expect(v.loyaltyAdjustment).toBeUndefined();
    expect(text(buildInvoiceDoc({ ...v, items: v.items.map(({ huids, ...i }: any) => i) }, { paper: 'A4' } as any))).not.toContain('HUID');
  });
});
