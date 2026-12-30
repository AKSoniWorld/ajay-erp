import { Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { Fake, fakeConn } from './fake-collection';

/** The real billing, stock, HUID, loyalty and customer account services on one stubbed database, to follow a bill and its returns through all books. */
export async function makeTill() {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  const { PosService } = await import('../../src/modules/pos/pos.service'), { RatesService } = await import('../../src/modules/rates/rates.service'), { InventoryService } = await import('../../src/modules/inventory/inventory.service');
  const { ProductsService } = await import('../../src/modules/catalog/products.service'), { HuidService } = await import('../../src/modules/huid/huid.service'), { LoyaltyService } = await import('../../src/modules/loyalty/loyalty.service'), { AccountsService } = await import('../../src/modules/accounts/accounts.service');
  const shop: { standardMaking?: any } = {};                      // what a test may change
  const oid = () => new Types.ObjectId(), BRANCH = oid(), CUST = oid(), CHAIN = oid(), RING = oid(), HIDDEN = oid().toHexString();
  const invoices = new Fake(), products = new Fake(), counters = new Fake(), stock = new Fake(), moves = new Fake(), huids = new Fake(), points = new Fake(), pointsLedger = new Fake(), config = new Fake(), accounts = new Fake(), ledger = new Fake(), none: any = new Fake();
  const create = invoices.create.bind(invoices); invoices.create = async (d: any, o?: any) => create(Array.isArray(d) ? d : { status: 'DRAFT', type: 'SALE', updatedAt: new Date(), ...d }, o);
  const orderRows = new Fake(), conn: any = fakeConn(orderRows, products, invoices, counters, stock, moves, huids, points, pointsLedger, accounts, ledger);
  const gold = { metal: 'GOLD', karat: 22, purityPct: 91.6, hsn: '7113', stoneValuePaise: 0, active: true };
  await products.create([{ _id: CHAIN, name: 'Chain', sku: 'G-1', grossMg: 10_500, netMg: 10_000, makingType: 'PER_GRAM', makingValue: 50_000, ...gold }, { _id: RING, name: 'Ring', sku: 'G-2', grossMg: 3_333, netMg: 3_333, makingType: 'PERCENT', makingValue: 1_250, ...gold }]);
  await stock.create([CHAIN, RING].map(productId => ({ productId, branchId: BRANCH, qty: 10 }))); await huids.create(['AA1111', 'BB2222'].map(huid => ({ huid, productId: CHAIN, branchId: BRANCH, status: 'IN_STOCK', events: [] })));
  await accounts.create({ customerId: CUST, advancePaise: 0, duePaise: 0 }); await points.create({ customerId: CUST, points: 0, lifetimeEarned: 0 });
  const branches: any = { assertAllExist: async () => undefined, findOne: async () => ({ _id: BRANCH, name: 'Main', state: 'Jharkhand', gstRegistered: true, invoicePrefix: 'RNC1', invoicePaper: 'A4', standardMaking: shop.standardMaking }) }, customers: any = { findOne: async () => ({ _id: CUST, name: 'Anita', mobile: '9811111111' }) };
  const rate = (kind: string, ratePerGramPaise: number) => ({ _id: oid(), metal: 'GOLD', karat: 22, kind, ratePerGramPaise, at: new Date('2026-01-01') }), rateRows = [rate('SALE', 700_000), rate('EXCHANGE', 690_000)];
  const rateModel: any = { findOne: (f: any) => { const r = f.branchId ? null : rateRows.find(x => x.metal === f.metal && x.kind === f.kind && x.karat === f.karat) ?? null; return { sort: () => ({ session: () => ({ lean: async () => r }) }) }; } };
  (stock as any).aggregate = (st: any[]) => ({ session: async () => [{ qty: stock.docs.filter(s => String(s.productId) === String(st[0].$match.productId)).reduce((n, s) => n + Math.max(0, s.qty), 0) }] });       // pieces held in all branches
  const huid: any = new HuidService(huids as any, products as any, stock as any, conn), inventory: any = new InventoryService(stock as any, moves as any, products as any, conn, branches, huid);
  const categories: any = { hidden: async () => HIDDEN, assertPair: async () => undefined, onlyGroup: async () => undefined, codeOf: async () => 'RNG' }, catalog: any = new ProductsService(products as any, counters as any, categories, conn, inventory, huid, none);
  const loyalty: any = new LoyaltyService(points as any, pointsLedger as any, config as any, conn), account: any = new AccountsService(accounts as any, ledger as any, none, none, counters as any, conn, branches, customers, {} as any);
  const ok = async () => undefined;
  // custom orders: the real order and karigar services on the same database
  const { OrdersService } = await import('../../src/modules/orders/orders.service'), { KarigarService } = await import('../../src/modules/karigar/karigar.service');
  const karigars = new Fake(), jobs = new Fake(), jobLedger = new Fake(), held = new Fake(), lots: any[] = []; let no = 0;
  const side = () => ({ issuedFineMg: 0, receivedFineMg: 0, returnedFineMg: 0 }), addJob = jobs.create.bind(jobs); jobs.create = async (d: any, o?: any) => addJob(d.map((x: any) => ({ GOLD: side(), SILVER: side(), labourPaise: 0, ...x })), o);
  const bulk: any = { createLot: async (i: any, _u: any, _s: any, source: any) => { lots.push({ ...i, source }); return { lotNo: 'BK-1' }; } };
  const orderConn: any = fakeConn(orderRows, karigars, jobs, jobLedger, held, accounts, ledger), numbering: any = { next: async (_b: string, code: string) => `RNC1-${code}-${++no}` };
  const karigar: any = new KarigarService(karigars as any, jobs as any, jobLedger as any, held as any, orderConn, {} as any, bulk, numbering, branches, { register: () => undefined } as any);
  const orders: any = new OrdersService(orderRows as any, orderConn, numbering, branches, { ...customers, idsMatching: async () => [CUST], names: async () => new Map([[String(CUST), { name: 'Anita', mobile: '9811111111' }]]) } as any, account, karigar, bulk);
  const RAMESH = String((await karigars.create({ name: 'Ramesh', active: true, fineGoldMg: 0, fineSilverMg: 0, cashPaise: 0 }))._id), SURESH = String((await karigars.create({ name: 'Suresh', active: true, fineGoldMg: 0, fineSilverMg: 0, cashPaise: 0 }))._id);
  const pos: any = new PosService(invoices as any, products as any, counters as any, conn, new RatesService(rateModel, branches), inventory, branches, customers, catalog, { record: async () => ({ _id: oid() }) } as any,
    { checkUse: async () => ({ total: 0, available: 0 }) } as any, account, {} as any, { checkUse: async () => ({ total: 0, items: [] }) } as any, loyalty, huid, {} as any, { attach: ok, markSold: ok, release: ok } as any, {} as any, orders);
  const owner: AuthUser = { id: oid().toHexString(), name: 'Owner', role: 'OWNER', branchIds: [String(BRANCH)] };
  return {
    shop, orders, karigar, books: { orderRows, karigars, jobs, jobLedger, lots, products, stock },
    pos, owner, invoices, products, moves, huids, catalog, inventory, ledger, conn, ids: { BRANCH: String(BRANCH), CUST: String(CUST), CHAIN: String(CHAIN), RING: String(RING), RAMESH, SURESH },
    qty: (id: string) => stock.docs.find(s => String(s.productId) === id)?.qty, huid: (h: string) => huids.docs.find(x => x.huid === h)!, points: () => points.docs[0].points as number, account: () => accounts.docs[0],
    give: (x: { advancePaise?: number; points?: number }) => { if (x.advancePaise) accounts.docs[0].advancePaise += x.advancePaise; if (x.points) points.docs[0].points += x.points; }, breakLoyalty: () => { loyalty.reverseEarn = async () => { throw new Error('stopped'); }; },
    /** Makes and finishes a bill, paid in cash except for what is left as due. */
    async sell(lines: any[], o: { leaveDue?: number; advancePaise?: number; [k: string]: any } = {}) {
      const { leaveDue = 0, ...rest } = o, d: any = await pos.createDraft({ branchId: String(BRANCH), customerId: String(CUST), lines, ...rest }, owner), pay = d.totals.finalPayable - (rest.advancePaise ?? 0) - leaveDue;
      return pos.finalize(String(d._id), { payments: pay ? [{ mode: 'CASH', amountPaise: pay }] : [], ...(leaveDue && { allowDue: true }) }, owner) as Promise<any>;
    },
  };
}
