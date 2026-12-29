import { Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { Fake, fakeConn } from './fake-collection';

/** The real sync, billing and rate services with only the database and the modules around them stubbed. */
export const REG = new Types.ObjectId().toHexString(), UNREG = new Types.ObjectId().toHexString();       // a GST-registered and an unregistered branch
export const CUST = new Types.ObjectId().toHexString(), PROD = new Types.ObjectId().toHexString();
export const person = (role: AuthUser['role']): AuthUser => ({ id: new Types.ObjectId().toHexString(), name: role, role, branchIds: [REG, UNREG] });
const chain = { _id: PROD, name: 'Gold Chain', sku: 'G-1', hsn: '7113', metal: 'GOLD', karat: 22, purityPct: 91.6, grossMg: 10_500, netMg: 10_000, makingType: 'PER_GRAM', makingValue: 50_000, stoneValuePaise: 0, active: true };
// 10 g × ₹7,000 + ₹5,000 making = ₹75,000, with 3% GST ₹77,250. At a typed ₹6,900/g: ₹74,000, with GST ₹76,220.
export const PLAIN = 7_500_000, WITH_GST = 7_725_000, TYPED = 7_622_000;

export async function billing() {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });     // read when the config is first imported
  const { SyncService } = await import('../../src/modules/sync/sync.service'), { PosService } = await import('../../src/modules/pos/pos.service'), { RatesService } = await import('../../src/modules/rates/rates.service');
  const ops = new Fake(), invoices = new Fake(), counters = new Fake(), create = invoices.create.bind(invoices), stock = { qty: 5 }, setup: { staffDiscount?: any; standardMaking?: any; chain: any } = { chain: { ...chain } };      // what a test may change
  invoices.create = async (d: any) => create({ status: 'DRAFT', type: 'SALE', updatedAt: new Date(), ...d });          // what the schema adds
  const rateRows: any[] = [{ _id: new Types.ObjectId(), metal: 'GOLD', karat: 22, kind: 'SALE', ratePerGramPaise: 700_000, at: new Date('2026-01-01') }];
  const rateModel: any = { findOne: (f: any) => {
    const rows = rateRows.filter(r => r.metal === f.metal && r.kind === f.kind && r.karat === f.karat && !f.branchId && (!f.at || r.at <= f.at.$lte)).sort((a, b) => +b.at - +a.at);
    return { sort: () => ({ session: () => ({ lean: async () => rows[0] ?? null }) }) }; } };
  const branches: any = { assertAllExist: async () => undefined, findOne: async (id: string) => ({ gstRegistered: id === REG, invoicePrefix: id === REG ? 'RNC1' : 'UNR1', staffDiscount: setup.staffDiscount, standardMaking: setup.standardMaking }) };
  const rates = new RatesService(rateModel, branches), ok = async () => undefined;
  const inventory = { move: async (m: any) => { if (stock.qty + m.qty < 0 && !m.allowNegative) throw new Error('Insufficient stock'); stock.qty += m.qty; return { stock }; } };
  const pos = new PosService(invoices as any, { find: () => ({ session: () => ({ lean: async () => [setup.chain] }) }) } as any, counters as any, fakeConn(invoices, counters) as any, rates,
    inventory as any, branches, { findOne: ok } as any, {} as any, {} as any, { checkUse: async () => ({ total: 0, available: 0 }) } as any, { checkAdvance: ok } as any, {} as any,
    { checkUse: async () => ({ total: 0, items: [] }) } as any, { previewEarn: async () => 0, earn: async () => 0 } as any, { checkLines: ok, markSold: ok } as any, {} as any, { attach: ok, markSold: ok } as any, {} as any);
  const none: any = new Fake();
  const sync = new SyncService(ops as any, none, none, none, none, none, pos, {} as any, { upsertByMobile: async () => ({ customer: { _id: new Types.ObjectId(CUST) } }), names: async () => new Map([[CUST, { name: 'Anita', mobile: '9811111111' }]]) } as any, rates);
  const sold = () => invoices.docs.filter(i => i.status === 'FINAL');
  return { sync: sync as any, pos: pos as any, ops, invoices, rateRows, stock, sold, setup };
}
