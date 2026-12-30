import { Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { Fake, fakeConn } from './fake-collection';

const id = () => new Types.ObjectId().toHexString();
/** A collection with the defaults its schema gives. */
const withDefaults = (d: () => object) => { const f = new Fake(), create = f.create.bind(f); f.create = (i: any, o?: any) => create(Array.isArray(i) ? i.map(x => ({ ...d(), ...x })) : { ...d(), ...i }, o); return f; };
/** A collection with a unique requestId, as its schema asks for. */
const uniqueRequest = () => { const f = new Fake(), create = f.create.bind(f); f.create = async (rows: any, o?: any) => { for (const r of [rows].flat()) if (r.requestId && f.docs.some(d => d.requestId === r.requestId)) throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 }); return create(rows, o); }; return f; };
const strip = (v: any): any => JSON.parse(JSON.stringify(v, (k, x) => (/(^_id|Id|^at|At|^by|By)$/.test(k) ? undefined : x)));

/** The real money, metal and stock services on one stubbed database, with a customer, a supplier, a karigar and some stock to work with. */
export async function makeShop() {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  const S = {
    ...(await import('../../src/modules/suppliers/suppliers.service')), ...(await import('../../src/modules/suppliers/purchases.service')), ...(await import('../../src/modules/loans/loans.service')), ...(await import('../../src/modules/karigar/karigar.service')),
    ...(await import('../../src/modules/metal/metal.service')), ...(await import('../../src/modules/daybook/daybook.service')), ...(await import('../../src/modules/accounts/accounts.service')), ...(await import('../../src/modules/dairy/dairy.service')),
    ...(await import('../../src/modules/gold/gold.service')), ...(await import('../../src/modules/bulk/bulk.service')), ...(await import('../../src/modules/loyalty/loyalty.service')), ...(await import('../../src/modules/inventory/inventory.service')),
    ...(await import('../../src/modules/exchange/raw-inventory.service')), ...(await import('../../src/modules/diamond/diamond.service')), ...(await import('../../src/modules/transfers/transfers.service')), ...(await import('../../src/modules/huid/huid.service')), ...(await import('../../src/modules/catalog/products.service')), ...(await import('../../src/modules/item-source/item-source.service')), ...(await import('../../src/modules/orders/orders.service')),
  } as any;
  const A = id(), B = id(), CUST = id(), CAT = id(), SUB = id(), HIDDEN = id(), user: AuthUser = { id: id(), name: 'Admin', role: 'ADMIN', branchIds: [A, B] };
  const side = () => ({ issuedFineMg: 0, receivedFineMg: 0, returnedFineMg: 0 });
  const db: Record<string, Fake> = {
    suppliers: withDefaults(() => ({ balancePaise: 0, goldFineMg: 0, silverFineMg: 0, active: true })), supplierLedger: new Fake(), purchases: withDefaults(() => ({ status: 'ACTIVE' })),
    loans: withDefaults(() => ({ interestPaidPaise: 0, principalPaidPaise: 0 })), loanTxns: new Fake(), karigars: withDefaults(() => ({ fineGoldMg: 0, fineSilverMg: 0, cashPaise: 0, active: true })), jobs: withDefaults(() => ({ GOLD: side(), SILVER: side(), labourPaise: 0 })), karigarLedger: new Fake(), holdings: new Fake(),
    metalAccounts: new Fake(), metalLedger: new Fake(), rawTransfers: new Fake(), cash: new Fake(), accounts: new Fake(), ledger: new Fake(), schemes: withDefaults(() => ({ balancePaise: 0, paidPaise: 0 })), dairyPayments: new Fake(), dairyLedger: new Fake(),
    lots: uniqueRequest(), lotMoves: new Fake(), gold: uniqueRequest(), goldLedger: new Fake(), points: new Fake(), pointsLedger: new Fake(), config: new Fake(), stock: new Fake(), stockMoves: new Fake(), raw: new Fake(), rawMoves: new Fake(),
    stones: new Fake(), pieces: new Fake(), products: withDefaults(() => ({ active: true })), categories: new Fake(), transfers: withDefaults(() => ({ status: 'PENDING', history: [] })), counters: new Fake(), huids: withDefaults(() => ({ status: 'IN_STOCK', events: [] })), invoices: new Fake(), orders: withDefaults(() => ({ status: 'NEW', advances: [], designs: [], history: [] })),
  };
  // MongoDB runs conflicting transactions one after the other: the loser is retried
  const base = fakeConn(...Object.values(db)); let queue: Promise<any> = Promise.resolve();
  const conn: any = { ...base, collection: (name: string) => (name === 'invoices' ? db.invoices : base.collection()), transaction: (w: any) => { const r = queue.then(() => base.transaction(w)); queue = r.catch(() => 0); return r; } };
  const branches: any = { names: async () => [{ _id: A, name: 'Main', code: 'A' }, { _id: B, name: 'Second', code: 'B' }], assertAllExist: async () => undefined, findOne: async () => ({ invoicePrefix: 'RNC1', name: 'Main' }) }, customers: any = { findOne: async () => ({ name: 'Anita', mobile: '9811111111' }), names: async () => new Map() };
  const numbering: any = { next: async (_b: string, code: string) => { const c = await db.counters.findOneAndUpdate({ _id: code }, { $inc: { seq: 1 } }, { upsert: true }); return `RNC1-${code}-${c.seq}`; } };
  const rates: any = { currentByKind: async () => ({ GOLD_24K: { ratePerGramPaise: 1_000_000 }, SILVER: { ratePerGramPaise: 10_000 } }), latest: async () => ({ _id: id(), ratePerGramPaise: 900_000, source: 'GLOBAL', at: new Date() }) };
  const none: any = new Fake(), dayBook: any = { register: () => undefined }, categories: any = { assertPair: async () => undefined, onlyGroup: async () => undefined, codeOf: async () => 'RNG', hidden: async () => HIDDEN };
  const huid = new S.HuidService(db.huids, db.products, db.stock, conn), inventory = new S.InventoryService(db.stock, db.stockMoves, db.products, conn, branches, huid), raw = new S.RawInventoryService(db.raw, db.rawMoves, conn, branches), products = new S.ProductsService(db.products, db.counters, categories, conn, inventory, huid, db.suppliers);
  const suppliers = new S.SuppliersService(db.suppliers, db.supplierLedger, db.purchases, conn, numbering, branches, rates, raw), bulk = new S.BulkService(db.lots, db.lotMoves, db.products, db.categories, conn, inventory, products, numbering, branches);
  (db.stock as any).aggregate = () => ({ session: async () => [{ qty: db.stock.docs.reduce((n, x) => n + Math.max(0, x.qty), 0) }] });       // pieces held in all branches
  const dairy = new S.DairyService(db.schemes, db.dairyPayments, db.dairyLedger, db.counters, none, none, conn, branches, customers); dairy.cashToday = async () => 0;
  const accounts = new S.AccountsService(db.accounts, db.ledger, none, none, db.counters, conn, branches, customers, dairy);
  const services = {
    inventory, raw, products, suppliers, bulk, dairy, accounts, purchases: new S.PurchasesService(db.purchases, db.products, conn, suppliers, inventory, numbering, branches, bulk), loans: new S.LoansService(db.loans, db.loanTxns, conn, numbering, branches, customers, dayBook),
    karigar: new S.KarigarService(db.karigars, db.jobs, db.karigarLedger, db.holdings, conn, raw, bulk, numbering, branches, dayBook), metal: new S.MetalService(db.metalAccounts, db.metalLedger, db.rawTransfers, conn, raw, numbering, branches, customers),
    dayBook: new S.DayBookService(none, none, none, none, none, none, none, db.cash, none, none, numbering, branches, conn), loyalty: new S.LoyaltyService(db.points, db.pointsLedger, db.config, conn), gold: new S.GoldService(db.gold, db.goldLedger, db.counters, none, conn, rates, branches, customers, dairy, accounts),
    diamond: new S.DiamondService(db.stones, db.pieces, db.products, conn, inventory, products, numbering, branches), huid, transfers: new S.TransfersService(db.transfers, db.products, conn, inventory, branches, numbering, huid),
  } as Record<string, any>;
  services.itemSource = new S.ItemSourceService(db.products, conn, products, inventory, branches, bulk, services.purchases, suppliers, services.transfers);
  services.orders = new S.OrdersService(db.orders, conn, numbering, branches, customers, accounts, services.karigar, bulk);

  await db.categories.create([{ _id: new Types.ObjectId(CAT), name: 'Chains', parentId: null, active: true }]);
  const ids: Record<string, string> = { A, B, CUST, CAT, SUB, HIDDEN };
  const add = async (key: string, col: Fake, doc: object) => { ids[key] = String((await col.create(doc))._id); };
  await add('PROD', db.products, { name: 'Chain', sku: 'G-1', metal: 'GOLD', karat: 22, purityPct: 91.6, netMg: 5_000, grossMg: 5_000, categoryId: new Types.ObjectId(CAT) });
  await add('SUP', db.suppliers, { name: 'Bullion House', balancePaise: 50_000_000, goldFineMg: 50_000 });
  await add('KAR', db.karigars, { name: 'Ramesh' });
  await db.accounts.create({ customerId: new Types.ObjectId(CUST), advancePaise: 300_000, duePaise: 500_000 });
  await db.metalAccounts.create({ customerId: new Types.ObjectId(CUST), goldFineMg: 20_000, silverFineMg: 0 });
  await db.points.create({ customerId: new Types.ObjectId(CUST), points: 500, lifetimeEarned: 500 });
  await db.raw.create({ branchId: new Types.ObjectId(A), metal: 'GOLD', netMg: 100_000, fineMg: 91_600 });
  await db.stock.create({ branchId: new Types.ObjectId(A), productId: new Types.ObjectId(ids.PROD), qty: 10 });
  await add('SCHEME', db.schemes, { schemeNo: 'DY-0', customerId: new Types.ObjectId(CUST), branchId: new Types.ObjectId(A), startDate: new Date('2026-01-01'), monthlyPaise: 100_000, durationMonths: 11, schemeType: 'NORMAL', bonusInstallments: 0, status: 'ACTIVE', balancePaise: 5_000_000, paidPaise: 5_000_000 });
  await add('JOB', db.jobs, { jobNo: 'KJ-0', karigarId: new Types.ObjectId(ids.KAR), branchId: new Types.ObjectId(A), status: 'OPEN', description: 'Chains' });
  await add('LOT', db.lots, { lotNo: 'BK-0', branchId: new Types.ObjectId(A), categoryId: new Types.ObjectId(CAT), metal: 'GOLD', karat: 22, purityPct: 91.6, pieces: 10, netMg: 50_000, remainingPieces: 10, remainingNetMg: 50_000, status: 'OPEN', source: { kind: 'MANUAL' } });
  await add('GOLD', db.gold, { entitlementNo: 'GL-0', customerId: new Types.ObjectId(CUST), branchId: new Types.ObjectId(A), karat: 22, ratePerGramPaise: 900_000, goldMg: 5_000, remainingMg: 4_000, redeemedMg: 1_000, status: 'ACTIVE', source: { kind: 'PAYMENT' } });
  await add('LOAN', db.loans, { loanNo: 'LN-0', branchId: new Types.ObjectId(A), customerId: new Types.ObjectId(CUST), principalPaise: 5_000_000, outstandingPaise: 5_000_000, ratePctPerMonth: 2, startDate: '2026-01-01', maturityDate: '2027-01-01', accruedUpTo: '2026-01-01', interestDuePaise: 0, status: 'ACTIVE', items: [], totalValuePaise: 10_000_000 });
  const order = { customerId: new Types.ObjectId(CUST), branchId: new Types.ObjectId(A), item: { name: 'Bridal ring', metal: 'GOLD', karat: 22, pieces: 1, weightMg: 8_000 }, estimatePaise: 6_500_000, deliveryDate: '2099-01-10' }, made = { karigarId: new Types.ObjectId(ids.KAR), karigar: 'Ramesh' };
  await add('ORDER', db.orders, { ...order, orderNo: 'CO-0' }); await add('ORDER_OUT', db.orders, { ...order, ...made, orderNo: 'CO-00', status: 'WITH_KARIGAR', jobNo: 'KJ-00' });
  await add('ORDER_JOB', db.jobs, { jobNo: 'KJ-00', karigarId: made.karigarId, branchId: order.branchId, orderId: new Types.ObjectId(ids.ORDER_OUT), orderNo: 'CO-00', status: 'OPEN', description: 'CO-00: Bridal ring' }); await db.orders.updateOne({ orderNo: 'CO-00' }, { $set: { jobId: new Types.ObjectId(ids.ORDER_JOB) } });
  await add('ORDER_DONE', db.orders, { ...order, orderNo: 'CO-000', status: 'READY', done: { netMg: 7_900, grossMg: 8_000, fromKarigar: false, at: new Date() } });
  /** Everything in the books, without ids and times. */
  const books = () => strip(Object.fromEntries(Object.entries(db).map(([k, f]) => [k, f.docs])));
  return { db, conn, ids, user, services, books };
}

/** Every entry that is protected by saveOnce(): how the controller calls it, with its form. `b` is what the form sends, without the id. */
export type Shop = Awaited<ReturnType<typeof makeShop>>;
export const ENTRIES: Record<string, { body: (i: Shop['ids']) => any; other: object; save: (s: Shop, b: any) => Promise<any> }> = {
  'supplier payment': { body: i => ({ branchId: i.A, amountPaise: 1_000_000, mode: 'CASH' }), other: { amountPaise: 2_000_000 }, save: (s, b) => s.services.suppliers.pay(s.ids.SUP, b, s.user) },
  'supplier payment that settles gold': { body: i => ({ branchId: i.A, amountPaise: 1_000_000, mode: 'BANK', settles: 'GOLD' }), other: { mode: 'UPI' }, save: (s, b) => s.services.suppliers.pay(s.ids.SUP, b, s.user) },
  'metal given to a supplier': { body: i => ({ branchId: i.A, metal: 'GOLD', netMg: 10_000, purityPct: 91.6, fromRawInventory: true }), other: { netMg: 9_000 }, save: (s, b) => s.services.suppliers.payMetal(s.ids.SUP, b, s.user) },
  'supplier rate cut': { body: () => ({ direction: 'CASH_TO_FINE', metal: 'GOLD', amountPaise: 1_000_000 }), other: { amountPaise: 1_500_000 }, save: (s, b) => s.services.suppliers.convert(s.ids.SUP, b, s.user) },
  'supplier correction': { body: () => ({ type: 'INCREASE', amountPaise: 1_000, reason: 'old bill' }), other: { type: 'DECREASE' }, save: (s, b) => s.services.suppliers.adjust(s.ids.SUP, b, s.user) },
  'purchase': { body: i => ({ supplierId: i.SUP, branchId: i.A, billNo: 'B-7', billDate: new Date('2026-12-20'), items: [{ productId: i.PROD, qty: 2, unitCostPaise: 100_000, settleInFine: true }, { qty: 1, unitCostPaise: 50_000, bulk: { metal: 'GOLD', karat: 22, categoryId: i.CAT, pieces: 3, netMg: 11_000 } }], payment: { amountPaise: 50_000, mode: 'CASH' } }), other: { gstPaise: 1 }, save: (s, b) => s.services.purchases.create(b, s.user) },
  'new loan': { body: i => ({ customerId: i.CUST, branchId: i.A, principalPaise: 1_000_000, ratePctPerMonth: 2, mode: 'UPI', startDate: '2026-12-01', items: [{ description: 'Bangles', metal: 'GOLD', karat: 22, grossMg: 21_000, netMg: 20_000, valuePaise: 14_000_000 }] }), other: { principalPaise: 2_000_000 }, save: (s, b) => s.services.loans.create(b, s.user) },
  'loan payment': { body: () => ({ interestPaise: 100_000, principalPaise: 200_000, mode: 'CASH' }), other: { principalPaise: 100 }, save: (s, b) => s.services.loans.pay(s.ids.LOAN, b, s.user) },
  'karigar job': { body: i => ({ karigarId: i.KAR, branchId: i.A, description: '10 chains' }), other: { description: '20 chains' }, save: (s, b) => s.services.karigar.createJob(b, s.user) },
  'metal given to a karigar': { body: () => ({ metal: 'GOLD', karat: 22, netMg: 10_000, fromRawStock: true }), other: { netMg: 1 }, save: (s, b) => s.services.karigar.issue(s.ids.JOB, b, s.user) },
  'goods from a karigar': { body: i => ({ metal: 'GOLD', karat: 22, netMg: 9_000, labourPaise: 50_000, categoryId: i.CAT, pieces: 4 }), other: { pieces: 5 }, save: (s, b) => s.services.karigar.receive(s.ids.JOB, b, s.user) },
  'metal back from a karigar': { body: () => ({ metal: 'GOLD', karat: 22, netMg: 1_000, toRawStock: true }), other: { netMg: 2_000 }, save: (s, b) => s.services.karigar.returnMetal(s.ids.JOB, b, s.user) },
  'custom order with advance': { body: i => ({ branchId: i.A, customerId: i.CUST, item: { name: 'Nose pin', metal: 'GOLD', karat: 18, pieces: 1, weightMg: 1_200 }, estimatePaise: 1_500_000, deliveryDate: '2099-02-01', advance: { amountPaise: 500_000, mode: 'UPI' } }), other: { estimatePaise: 1_400_000 }, save: (s, b) => s.services.orders.create(b, s.user) },
  'custom order given to a karigar at once': { body: i => ({ branchId: i.A, customerId: i.CUST, item: { name: 'Payal', metal: 'SILVER', purityPct: 92.5, pieces: 2 }, deliveryDate: '2099-02-01', karigarId: i.KAR }), other: { deliveryDate: '2099-02-02' }, save: (s, b) => s.services.orders.create(b, s.user) },
  'more advance for an order': { body: () => ({ amountPaise: 200_000, mode: 'CASH' }), other: { mode: 'UPI' }, save: (s, b) => s.services.orders.addAdvance(s.ids.ORDER, b, s.user) },
  'karigar payment': { body: i => ({ branchId: i.A, amountPaise: 100_000, mode: 'CASH' }), other: { mode: 'UPI' }, save: (s, b) => s.services.karigar.pay(s.ids.KAR, b, s.user) },
  'shop expense': { body: i => ({ branchId: i.A, day: '2026-12-20', kind: 'EXPENSE', mode: 'CASH', amountPaise: 40_000, category: 'Tea' }), other: { kind: 'OTHER_OUT' }, save: (s, b) => s.services.dayBook.createEntry(b, s.user) },
  'metal deposit': { body: i => ({ customerId: i.CUST, branchId: i.A, metal: 'GOLD', karat: 22, netMg: 10_000, toRawStock: true }), other: { netMg: 11_000 }, save: (s, b) => s.services.metal.deposit(b, s.user) },
  'metal withdrawal': { body: i => ({ customerId: i.CUST, branchId: i.A, metal: 'GOLD', karat: 22, netMg: 5_000, fromRawStock: true }), other: { karat: 18 }, save: (s, b) => s.services.metal.withdraw(b, s.user) },
  'metal account correction': { body: i => ({ customerId: i.CUST, branchId: i.A, metal: 'GOLD', fineMg: -1_000, reason: 'recount' }), other: { fineMg: 1_000 }, save: (s, b) => s.services.metal.adjust(b, s.user) },
  'raw metal transfer': { body: i => ({ fromBranchId: i.A, toBranchId: i.B, metal: 'GOLD', netMg: 10_000, fineMg: 9_160 }), other: { netMg: 9_999 }, save: (s, b) => s.services.metal.transferRaw(b, s.user) },
  'raw metal correction': { body: i => ({ branchId: i.A, metal: 'GOLD', type: 'ADJUST', netMg: -1_000, fineMg: -916, note: 'recount' }), other: { note: 'something else' }, save: (s, b) => s.services.raw.adjust(b, s.user.id) },
  'stock correction': { body: i => ({ productId: i.PROD, branchId: i.A, qty: -1, type: 'ADJUST', note: 'damaged' }), other: { qty: -2 }, save: (s, b) => s.services.inventory.adjust(b, s.user.id) },
  'opening stock': { body: i => ({ productId: i.PROD, branchId: i.B, qty: 5, type: 'OPENING' }), other: { qty: 6 }, save: (s, b) => s.services.inventory.adjust(b, s.user.id) },
  'stock transfer': { body: i => ({ fromBranchId: i.A, toBranchId: i.B, items: [{ productId: i.PROD, qty: 2 }] }), other: { note: 'x' }, save: (s, b) => s.services.transfers.create(b, s.user) },
  'new product with stock': { body: i => ({ name: 'Ring', categoryId: i.CAT, metal: 'GOLD', karat: 22, grossMg: 4_000, branchId: i.A, openingQty: 2 }), other: { openingQty: 3 }, save: (s, b) => s.services.products.add(b, s.user.id) },
  'new product': { body: i => ({ name: 'Ring', categoryId: i.CAT, subcategoryId: i.SUB, metal: 'GOLD', karat: 22, grossMg: 4_000 }), other: { name: 'Rings' }, save: (s, b) => s.services.products.add(b, s.user.id) },
  'loose stones': { body: i => ({ branchId: i.A, shape: 'ROUND', caratHundredths: 25, costPaise: 4_000_000, pricePaise: 5_500_000, copies: 3 }), other: { copies: 2 }, save: (s, b) => s.services.diamond.createStones(b, s.user) },
  'combined stock correction': { body: () => ({ pieces: -1, netMg: -5_000, reason: 'recount' }), other: { pieces: -2 }, save: (s, b) => s.services.bulk.adjust(s.ids.LOT, b, s.user) },
  'customer balance correction': { body: () => ({ account: 'DUE', type: 'DECREASE', amountPaise: 1_000, reason: 'write off' }), other: { account: 'ADVANCE' }, save: (s, b) => s.services.accounts.adjust(s.ids.CUST, b, s.user) },
  'new dairy scheme': { body: i => ({ customerId: i.CUST, branchId: i.A, startDate: new Date('2026-12-01'), monthlyPaise: 100_000, durationMonths: 11, type: 'NORMAL' }), other: { durationMonths: 6 }, save: (s, b) => s.services.dairy.createScheme(b, s.user) },
  'dairy balance correction': { body: i => ({ schemeId: i.SCHEME, type: 'DEBIT', amountPaise: 1_000, reason: 'typed twice' }), other: { type: 'CREDIT' }, save: (s, b) => s.services.dairy.manualAdjust(b, s.user) },
  'gold entitlement correction': { body: () => ({ type: 'CREDIT', goldMg: 100, reason: 'bill returned' }), other: { type: 'DEBIT' }, save: (s, b) => s.services.gold.adjust(s.ids.GOLD, b, s.user) },
  'loyalty points correction': { body: i => ({ customerId: i.CUST, points: -50, reason: 'typed twice' }), other: { points: 50 }, save: (s, b) => s.services.loyalty.adjust(b, s.user) },
};
