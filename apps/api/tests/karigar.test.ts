import { beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { Fake, fakeConn } from './helpers/fake-collection';

let KarigarService: any, jobWastage: any;
beforeAll(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  ({ KarigarService, jobWastage } = await import('../src/modules/karigar/karigar.service'));
});
const A = new Types.ObjectId().toHexString(), CAT = new Types.ObjectId().toHexString();
const owner: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Owner', role: 'OWNER', branchIds: [A] };
const other: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Other', role: 'OWNER', branchIds: [new Types.ObjectId().toHexString()] };
let karigars: Fake, jobs: Fake, ledger: Fake, holdings: Fake, svc: any, rawCalls: any[], lotCalls: any[], registered: any, seq: number, k: any;
beforeEach(async () => {
  seq = 0; rawCalls = []; lotCalls = []; registered = {}; karigars = new Fake(); jobs = new Fake(); ledger = new Fake(); holdings = new Fake();
  const jc = jobs.create.bind(jobs);                      // schema defaults of a new job
  jobs.create = async (i: any, o?: any) => jc([].concat(i).map((j: any) => ({ GOLD: { issuedFineMg: 0, receivedFineMg: 0, returnedFineMg: 0 }, SILVER: { issuedFineMg: 0, receivedFineMg: 0, returnedFineMg: 0 }, labourPaise: 0, ...j })) as any, o);
  const kc = karigars.create.bind(karigars);
  karigars.create = async (i: any, o?: any) => kc({ fineGoldMg: 0, fineSilverMg: 0, cashPaise: 0, active: true, ...i }, o);
  const raw: any = { move: async (i: any) => { rawCalls.push(i); } };
  const bulk: any = { createLot: async (i: any, _u: any, _s: any, src: any) => { lotCalls.push({ i, src }); return { lotNo: 'RNC1-BK-2627-000001' }; } };
  const numbering: any = { next: async (_b: string, kind: string) => `RNC1-${kind}-2627-${String(++seq).padStart(6, '0')}` };
  const branches: any = { assertAllExist: async () => undefined };
  const dayBook: any = { register: (n: string, f: any) => { registered[n] = f; } };
  svc = new KarigarService(karigars as any, jobs as any, ledger as any, holdings as any, fakeConn(karigars, jobs, ledger, holdings) as any, raw, bulk, numbering, branches, dayBook);
  svc.onModuleInit();
  k = await svc.create({ name: 'Ramesh' }, owner);
});
const newJob = async (o: any = {}) => String(((await svc.createJob({ karigarId: String(k._id), branchId: A, description: 'Chain order', ...o }, owner)) as any)._id);

describe('job work', () => {
  it('metal issued is counted in fine weight, whatever the purity', async () => {
    const id = await newJob();
    await svc.issue(id, { metal: 'GOLD', karat: 22, netMg: 100_000 }, owner);                      // 100 g 22K = 91.6 g fine
    await svc.issue(id, { metal: 'GOLD', karat: 18, netMg: 20_000 }, owner);                       // 20 g 18K = 15 g fine
    expect(karigars.docs[0].fineGoldMg).toBe(91_600 + 15_000);
    expect(jobs.docs[0].GOLD.issuedFineMg).toBe(106_600); expect(ledger.docs.map(l => l.kind)).toEqual(['ISSUE', 'ISSUE']);
  });
  it('issuing "from raw stock" takes it out of the branch raw metal stock', async () => {
    const id = await newJob(); await svc.issue(id, { metal: 'GOLD', karat: 22, netMg: 50_000, fromRawStock: true }, owner);
    expect(rawCalls[0]).toMatchObject({ branchId: A, metal: 'GOLD', type: 'MELT_OUT', netMg: -50_000, fineMg: -45_800, refType: 'KARIGAR' });
    await svc.returnMetal(id, { metal: 'GOLD', karat: 22, netMg: 5_000, toRawStock: true }, owner);
    expect(rawCalls[1]).toMatchObject({ type: 'ADJUST', netMg: 5_000, fineMg: 4_580 });
  });
  it('finished goods back: fine weight comes off what the karigar holds, labour is added; goods can become a combined lot', async () => {
    const id = await newJob(); await svc.issue(id, { metal: 'GOLD', karat: 22, netMg: 100_000 }, owner);
    await svc.receive(id, { metal: 'GOLD', karat: 22, netMg: 97_000, labourPaise: 4_850_00, categoryId: CAT, pieces: 10 }, owner);
    expect(karigars.docs[0]).toMatchObject({ fineGoldMg: 91_600 - 88_852, cashPaise: 4_850_00 });
    expect(lotCalls[0]).toMatchObject({ i: { branchId: A, metal: 'GOLD', karat: 22, pieces: 10, netMg: 97_000 }, src: { kind: 'KARIGAR' } });
    expect(ledger.docs.at(-1)).toMatchObject({ kind: 'RECEIPT', lotNo: 'RNC1-BK-2627-000001', cashPaise: 4_850_00, fineMg: -88_852 });
  });
  it('closing the job fixes the wastage: given − goods back − unused metal back', async () => {
    const id = await newJob(); await svc.issue(id, { metal: 'GOLD', karat: 22, netMg: 100_000 }, owner);
    await svc.receive(id, { metal: 'GOLD', karat: 22, netMg: 96_000, categoryId: CAT, pieces: 8 }, owner); await svc.returnMetal(id, { metal: 'GOLD', karat: 22, netMg: 2_000 }, owner);
    const closed: any = await svc.closeJob(id, owner);
    expect(closed.summary.GOLD).toEqual({ lostFineMg: 91_600 - 87_936 - 1_832, pct: 2 });             // 1.832 g fine lost = 2%
    expect(closed).toMatchObject({ status: 'CLOSED', wastage: { GOLD: 1_832, SILVER: 0 } });
    await expect(svc.issue(id, { metal: 'GOLD', karat: 22, netMg: 1000 }, owner)).rejects.toThrow('closed');
    await expect(svc.closeJob(id, owner)).rejects.toThrow('closed');
  });
  it('silver is tracked separately and needs its purity', async () => {
    const id = await newJob();
    await expect(svc.issue(id, { metal: 'SILVER', netMg: 1000 }, owner)).rejects.toThrow('purityPct');
    await svc.issue(id, { metal: 'SILVER', purityPct: 92.5, netMg: 200_000 }, owner);
    expect(karigars.docs[0]).toMatchObject({ fineSilverMg: 185_000, fineGoldMg: 0 });
  });
  it('finished goods always enter the branch stock as a lot, and leave the karigar\'s stock in the same step', async () => {
    const id = await newJob(); await svc.issue(id, { metal: 'GOLD', karat: 22, netMg: 100_000 }, owner);
    await svc.receive(id, { metal: 'GOLD', karat: 22, netMg: 60_000, categoryId: CAT, pieces: 6 }, owner);
    expect(lotCalls).toHaveLength(1); expect(lotCalls[0]).toMatchObject({ i: { netMg: 60_000, pieces: 6, branchId: A }, src: { kind: 'KARIGAR' } });
    expect(holdings.docs[0]).toMatchObject({ netMg: 40_000, fineMg: 36_640 });
  });
});

describe('labour and access', () => {
  it('labour paid reduces what is owed (an advance can take it below zero) and shows in the day book as money out', async () => {
    const id = await newJob(); await svc.issue(id, { metal: 'GOLD', karat: 22, netMg: 10_000 }, owner);
    await svc.receive(id, { metal: 'GOLD', karat: 22, netMg: 9_000, labourPaise: 1_000_00, categoryId: CAT, pieces: 2 }, owner);
    await svc.pay(String(k._id), { branchId: A, amountPaise: 1_500_00, mode: 'CASH' }, owner);
    expect(karigars.docs[0].cashPaise).toBe(-500_00);
    const rows = await registered.karigar({ branchIds: [new Types.ObjectId(A)], from: new Date(0), to: new Date(Date.now() + 86_400_000) });
    expect(rows).toHaveLength(1); expect(rows[0]).toMatchObject({ direction: 'OUT', mode: 'CASH', amountPaise: 1_500_00, source: 'KARIGAR' });
  });
  it('another branch\'s owner cannot work on this branch\'s jobs', async () => {
    const id = await newJob();
    await expect(svc.issue(id, { metal: 'GOLD', karat: 22, netMg: 1000 }, other)).rejects.toThrow('Branch access denied');
    await expect(svc.createJob({ karigarId: String(k._id), branchId: A, description: 'x y' }, other)).rejects.toThrow('Branch access denied');
  });
  it('overdue open jobs are listed for reminders', async () => {
    await newJob({ dueDate: '2024-01-10' }); await newJob({ dueDate: '2999-01-01', description: 'later job' });
    const o = await svc.overdueJobs(undefined, '2024-02-01'); expect(o).toHaveLength(1); expect(o[0]).toMatchObject({ karigar: 'Ramesh', dueDate: '2024-01-10' });
  });
  it('wastage maths is pure', () => { expect(jobWastage({ GOLD: { issuedFineMg: 1000, receivedFineMg: 900, returnedFineMg: 50 }, SILVER: { issuedFineMg: 0, receivedFineMg: 0, returnedFineMg: 0 } }).GOLD).toEqual({ lostFineMg: 50, pct: 5 }); });
});

describe('karigar stock (separate from shop stock)', () => {
  const held = (id: string) => holdings.docs.filter(h => String(h.karigarId) === id).map(h => ({ metal: h.metal, p: h.purityPct, net: h.netMg, fine: h.fineMg }));
  it('metal issued is held by purity; goods received and metal returned take it down', async () => {
    const id = await newJob(); const kid = String(k._id);
    await svc.issue(id, { metal: 'GOLD', karat: 22, netMg: 100_000 }, owner); await svc.issue(id, { metal: 'GOLD', karat: 18, netMg: 20_000 }, owner); await svc.issue(id, { metal: 'SILVER', purityPct: 92.5, netMg: 50_000 }, owner);
    expect(held(kid)).toEqual(expect.arrayContaining([{ metal: 'GOLD', p: 91.6, net: 100_000, fine: 91_600 }, { metal: 'GOLD', p: 75, net: 20_000, fine: 15_000 }, { metal: 'SILVER', p: 92.5, net: 50_000, fine: 46_250 }]));
    await svc.receive(id, { metal: 'GOLD', karat: 22, netMg: 90_000, categoryId: CAT, pieces: 9 }, owner); await svc.returnMetal(id, { metal: 'GOLD', karat: 18, netMg: 5_000 }, owner);
    expect(held(kid)).toEqual(expect.arrayContaining([{ metal: 'GOLD', p: 91.6, net: 10_000, fine: 9_160 }, { metal: 'GOLD', p: 75, net: 15_000, fine: 11_250 }]));
  });
  it('the fine weights in the register always add up to the karigar\'s balance', async () => {
    const id = await newJob(); await svc.issue(id, { metal: 'GOLD', karat: 22, netMg: 100_000 }, owner); await svc.issue(id, { metal: 'GOLD', karat: 18, netMg: 20_000 }, owner);
    await svc.receive(id, { metal: 'GOLD', karat: 24, netMg: 70_000, categoryId: CAT, pieces: 3 }, owner);                 // goods back in a different purity
    const sum = holdings.docs.filter(h => h.metal === 'GOLD').reduce((s, h) => s + h.fineMg, 0); expect(sum).toBe(karigars.docs[0].fineGoldMg);
    expect(held(String(k._id)).find(h => h.p === 100)).toMatchObject({ net: -70_000 });                                      // the purity difference is visible, not hidden
  });
  it('the report lists non-zero holdings with totals, and keeps an owner to their branches', async () => {
    const id = await newJob(); await svc.issue(id, { metal: 'GOLD', karat: 22, netMg: 100_000 }, owner); await svc.issue(id, { metal: 'SILVER', purityPct: 92.5, netMg: 40_000 }, owner);
    await svc.receive(id, { metal: 'GOLD', karat: 22, netMg: 100_000, categoryId: CAT, pieces: 5 }, owner);                 // gold fully received: that row disappears
    const r = await svc.stock({}, owner); expect(r.items.map((x: any) => x.metal)).toEqual(['SILVER']); expect(r.totals).toMatchObject({ GOLD: { fineMg: 0 }, SILVER: { netMg: 40_000, fineMg: 37_000 } });
    await expect(svc.stock({ branchId: new Types.ObjectId().toHexString() }, owner)).rejects.toThrow('Branch access denied');
  });
  it('can be rebuilt from the ledger', async () => {
    const id = await newJob(); await svc.issue(id, { metal: 'GOLD', karat: 22, netMg: 100_000 }, owner); await svc.receive(id, { metal: 'GOLD', karat: 22, netMg: 60_000, categoryId: CAT, pieces: 6 }, owner);
    holdings.docs.length = 0; holdings.docs.push({ ...holdings.docs[0] }); holdings.docs.length = 0;                      // lose the register
    expect(await svc.rebuildStock()).toEqual({ rebuilt: 1 }); expect(holdings.docs[0]).toMatchObject({ netMg: 40_000, fineMg: 36_640 });
  });
});
