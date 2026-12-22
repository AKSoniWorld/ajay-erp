import { beforeEach, describe, expect, it } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { RatesService } from '../src/modules/rates/rates.service';

/** A tiny in-memory stand-in for the Rate model: enough query support for RatesService (no database needed). */
class FakeRateModel {
  docs: any[] = []; now = new Date('2026-01-01T09:00:00Z');
  private match(d: any, f: Record<string, any>): boolean {
    return Object.entries(f).every(([k, v]) => {
      if (k === '$or') return (v as any[]).some(x => this.match(d, x));
      if (k === 'at') return d.at <= v.$lte;
      if (v === null) return d[k] === undefined || d[k] === null;
      return String(d[k]) === String(v);
    });
  }
  private query(f: Record<string, any>) {
    let rows = this.docs.filter(d => this.match(d, f)).sort((a, b) => +b.at - +a.at || String(b._id).localeCompare(String(a._id)));
    const q: any = { sort: () => q, session: () => q, skip: (n: number) => { rows = rows.slice(n); return q; }, limit: (n: number) => { rows = rows.slice(0, n); return q; }, lean: async () => rows };
    return q;
  }
  findOne(f: Record<string, any>) { const q = this.query(f); return { sort: () => ({ session: () => ({ lean: async () => (await q.lean())[0] ?? null }) }) }; }
  find(f: Record<string, any>) { return this.query(f); }
  async countDocuments(f: Record<string, any>) { return this.docs.filter(d => this.match(d, f)).length; }
  async create(doc: any) { const row = { ...doc, _id: new Types.ObjectId(), at: new Date(this.now) }; this.docs.push(row); this.now = new Date(+this.now + 60_000); return row; }
}

const A = new Types.ObjectId().toHexString(), B = new Types.ObjectId().toHexString(), ADMIN = new Types.ObjectId().toHexString(), OWNER_A = new Types.ObjectId().toHexString();
let model: FakeRateModel, svc: RatesService;
const hoRate = (paise: number, extra: any = {}) => svc.set({ metal: 'GOLD', karat: 22, kind: 'SALE', ratePerGramPaise: paise, reason: 'morning rate', ...extra }, ADMIN);
const branchRate = (branch: string, paise: number, extra: any = {}) => svc.setBranch(branch, { metal: 'GOLD', karat: 22, ratePerGramPaise: paise, reason: 'local rate', ...extra }, OWNER_A);
const use = async (branch?: string) => (await svc.currentSale(undefined, undefined, branch)).GOLD_22K;

beforeEach(() => { model = new FakeRateModel(); svc = new RatesService(model as any, { assertAllExist: async () => undefined } as any); });

describe('metal rate hierarchy', () => {
  it('a branch with no rate of its own uses the latest head-office rate', async () => {
    await hoRate(700_000); await hoRate(705_000);
    expect(await use(A)).toMatchObject({ ratePerGramPaise: 705_000, source: 'GLOBAL' });
    expect(await use(B)).toMatchObject({ ratePerGramPaise: 705_000, source: 'GLOBAL' });
    expect(await use()).toMatchObject({ ratePerGramPaise: 705_000 });
  });

  it('a branch override changes only that branch', async () => {
    await hoRate(700_000); await branchRate(A, 712_000);
    expect(await use(A)).toMatchObject({ ratePerGramPaise: 712_000, source: 'BRANCH' });
    expect(await use(B)).toMatchObject({ ratePerGramPaise: 700_000, source: 'GLOBAL' });
    expect(await use()).toMatchObject({ ratePerGramPaise: 700_000 });                       // head office untouched
  });

  it('a later admin update reaches branches without an override; the overriding branch keeps its own rate', async () => {
    await hoRate(700_000); await branchRate(A, 712_000); await hoRate(706_000);
    expect(await use(A)).toMatchObject({ ratePerGramPaise: 712_000, source: 'BRANCH' });
    expect(await use(B)).toMatchObject({ ratePerGramPaise: 706_000, source: 'GLOBAL' });
  });

  it('the branch can go back to head office; every row stays in the history', async () => {
    await hoRate(700_000); await branchRate(A, 712_000); await hoRate(706_000);
    await svc.clearBranch(A, { metal: 'GOLD', karat: 22 }, OWNER_A);
    expect(await use(A)).toMatchObject({ ratePerGramPaise: 706_000, source: 'GLOBAL' });
    const h = await svc.history({ branchId: A, page: 1, limit: 50 } as any);
    expect(h.total).toBe(4);                                                                  // 2 head office + override + return
    expect(h.items.filter((r: any) => String(r.branchId) === A).map((r: any) => !!r.inherit).sort()).toEqual([false, true]);
    expect((await svc.history({ page: 1, limit: 50 } as any)).total).toBe(2);                // no branch given → head office only (no leak of branch data)
    expect((await svc.history({ branchId: B, page: 1, limit: 50 } as any)).total).toBe(2);    // another branch never sees A's changes
  });

  it('can price a past moment: the rate that was in force then (offline sales)', async () => {
    await hoRate(700_000); const t1 = new Date(model.now);
    await branchRate(A, 712_000); const t2 = new Date(model.now);
    await hoRate(706_000);
    expect((await svc.currentSale(undefined, new Date(+t1 - 1), A)).GOLD_22K.ratePerGramPaise).toBe(700_000);
    expect((await svc.currentSale(undefined, t2, A)).GOLD_22K).toMatchObject({ ratePerGramPaise: 712_000, source: 'BRANCH' });
    expect((await svc.currentSale(undefined, undefined, B)).GOLD_22K.ratePerGramPaise).toBe(706_000);
  });

  it('only selling rates are per branch: old-metal and supplier rates stay head-office', async () => {
    await svc.set({ metal: 'GOLD', karat: 22, kind: 'EXCHANGE', ratePerGramPaise: 650_000, reason: 'exchange rate' }, ADMIN);
    await hoRate(700_000); await branchRate(A, 712_000);
    expect((await svc.currentByKind('EXCHANGE', undefined, undefined, A)).GOLD_22K).toMatchObject({ ratePerGramPaise: 650_000, source: 'GLOBAL' });
  });

  it('shows the head-office rate next to a branch override (for the rates screen)', async () => {
    await hoRate(700_000); await branchRate(A, 712_000);
    const cur: any = await svc.current(A);
    expect(cur.GOLD_22K.SALE).toMatchObject({ ratePerGramPaise: 712_000, source: 'BRANCH', global: { ratePerGramPaise: 700_000 } });
    expect((await svc.current(B) as any).GOLD_22K.SALE.global).toBeUndefined();
  });

  it('guards: >10% jump needs confirmation; nothing to clear; gold needs a karat', async () => {
    await hoRate(700_000);
    await expect(branchRate(A, 900_000)).rejects.toThrow('more than 10%');
    await expect(branchRate(A, 900_000, { confirmLargeChange: true })).resolves.toBeTruthy();
    await expect(svc.clearBranch(B, { metal: 'GOLD', karat: 22 }, OWNER_A)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.setBranch(A, { metal: 'GOLD', ratePerGramPaise: 700_000, reason: 'no karat' } as any, OWNER_A)).rejects.toThrow('karat');
  });

  it('silver has one rate and the same hierarchy', async () => {
    await svc.set({ metal: 'SILVER', kind: 'SALE', ratePerGramPaise: 9_000, reason: 'silver rate' }, ADMIN);
    await svc.setBranch(A, { metal: 'SILVER', ratePerGramPaise: 9_200, reason: 'local silver' }, OWNER_A);
    expect((await svc.currentSale(undefined, undefined, A)).SILVER).toMatchObject({ ratePerGramPaise: 9_200, source: 'BRANCH' });
    expect((await svc.currentSale(undefined, undefined, B)).SILVER).toMatchObject({ ratePerGramPaise: 9_000, source: 'GLOBAL' });
  });
});
