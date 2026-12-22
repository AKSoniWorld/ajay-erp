import { Types } from 'mongoose';

/** Minimal in-memory Mongo collection for unit tests: $inc/$set, $gte/$lte/$ne/$in/$exists filters, chaining, and snapshot/restore for transaction rollback. */
export class Fake {
  docs: any[] = [];
  private mk(d: any) { Object.defineProperty(d, 'toJSON', { value: () => ({ ...d }), enumerable: false, configurable: true }); return d; }
  ok(d: any, f: Record<string, any>): boolean {
    return Object.entries(f).every(([k, v]) => {
      if (k === '$or') return (v as any[]).some(x => this.ok(d, x));
      if (v instanceof RegExp) return v.test(String(d[k] ?? ''));
      if (v === null) return d[k] === undefined || d[k] === null;
      if (v && typeof v === 'object' && !(v instanceof Types.ObjectId) && !(v instanceof Date)) {
        if ('$gte' in v && !(d[k] >= v.$gte)) return false;
        if ('$gt' in v && !(d[k] > v.$gt)) return false;
        if ('$lte' in v && !(d[k] <= v.$lte)) return false;
        if ('$lt' in v && !(d[k] < v.$lt)) return false;
        if ('$ne' in v && String(d[k]) === String(v.$ne)) return false;
        if ('$nin' in v && v.$nin.map(String).includes(String(d[k]))) return false;
        if ('$in' in v && !v.$in.map(String).includes(String(d[k]))) return false;
        if ('$exists' in v && (d[k] !== undefined) !== v.$exists) return false;
        return true;
      }
      return String(d[k]) === String(v);
    });
  }
  private q(get: () => any) {
    const q: any = { session: () => q, select: () => q, lean: async () => get(), sort: () => q, skip: () => q, limit: () => q, then: (res: any, rej: any) => Promise.resolve(get()).then(res, rej) };
    return q;
  }
  async create(input: any, _opts?: any): Promise<any> { const single = !Array.isArray(input), arr: any[] = single ? [input] : input; const out = this.createMany(arr); return single ? out[0] : out; }
  private createMany(arr: any[]) { return arr.map(a => { const d = this.mk({ _id: new Types.ObjectId(), createdAt: new Date(), at: new Date(), ...a }); this.docs.push(d); return d; }); }
  findById(id: any) { return this.q(() => this.docs.find(d => String(d._id) === String(id)) ?? null); }
  findOne(f: any) { return this.q(() => this.docs.find(d => this.ok(d, f)) ?? null); }
  find(f: any = {}) { return this.q(() => this.docs.filter(d => this.ok(d, f))); }
  async exists(f: any) { return this.docs.some(d => this.ok(d, f)) ? { _id: 1 } : null; }
  countDocuments(f: any = {}) { return this.q(() => this.docs.filter(d => this.ok(d, f)).length); }
  private path(d: any, key: string, fn: (o: any, last: string) => void) {
    const parts = key.split('.'); let o = d;
    for (const k of parts.slice(0, -1)) o = (o[k] ??= {});
    fn(o, parts[parts.length - 1]);
  }
  private apply(d: any, u: any) {
    for (const [k, v] of Object.entries(u.$inc ?? {})) this.path(d, k, (o, l) => { o[l] = (o[l] ?? 0) + (v as number); });
    for (const [k, v] of Object.entries(u.$set ?? {})) this.path(d, k, (o, l) => { o[l] = v; });
    for (const k of Object.keys(u.$unset ?? {})) delete d[k];
    for (const [k, v] of Object.entries(u.$push ?? {})) (d[k] ??= []).push(v);
  }
  async findOneAndUpdate(f: any, u: any, o: any = {}) {
    let d = this.docs.find(x => this.ok(x, f));
    if (!d && o.upsert) { d = this.mk({ _id: f._id ?? new Types.ObjectId(), ...Object.fromEntries(Object.entries(f).filter(([k, v]) => !k.startsWith('$') && !(v && typeof v === 'object' && !(v instanceof Types.ObjectId) && !(v instanceof Date)))), ...(u.$setOnInsert ?? {}) }); this.docs.push(d); }
    if (!d) return null; this.apply(d, u); return d;
  }
  async deleteMany(f: any = {}) { const before = this.docs.length; this.docs = this.docs.filter(d => !this.ok(d, f)); return { deletedCount: before - this.docs.length }; }
  async insertMany(arr: any[]) { return this.createMany(arr); }
  async deleteOne(f: any) { const i = this.docs.findIndex(x => this.ok(x, f)); if (i >= 0) this.docs.splice(i, 1); return { deletedCount: i >= 0 ? 1 : 0 }; }
  async updateMany(f: any, u: any) { this.docs.filter(x => this.ok(x, f)).forEach(d => this.apply(d, u)); return {}; }
  async updateOne(f: any, u: any, o: any = {}) {
    let d = this.docs.find(x => this.ok(x, f));
    if (!d && o.upsert) { d = this.mk({ _id: new Types.ObjectId(), ...Object.fromEntries(Object.entries(f).filter(([k]) => !k.startsWith('$'))), ...(u.$setOnInsert ?? {}) }); this.docs.push(d); }
    if (d) this.apply(d, u); return {};
  }
  snapshot() { return this.docs.map(d => ({ ...d })); }
  restore(s: any[]) { this.docs = s.map(d => this.mk({ ...d })); }
}

/** A connection whose transaction() rolls every registered collection back if the callback throws — like MongoDB does. */
export const fakeConn = (...cols: Fake[]) => ({
  transaction: async (fn: (s: any) => Promise<any>) => {
    const snaps = cols.map(c => c.snapshot());
    try { return await fn({}); } catch (e) { cols.forEach((c, i) => c.restore(snaps[i])); throw e; }
  },
});
