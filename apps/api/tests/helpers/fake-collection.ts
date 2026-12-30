import { Types } from 'mongoose';

/** 'refreshTokens.hash' → the hash of every entry; an ordinary key → its value. */
const valuesAt = (d: any, k: string): any[] => { const [head, ...rest] = k.split('.'), v = d?.[head]; return !rest.length ? [v] : (Array.isArray(v) ? v : [v]).flatMap(x => valuesAt(x, rest.join('.'))); };

/** Minimal in-memory Mongo collection for unit tests: $inc/$set/$push/$pull and `array.$`, $gte/$lte/$ne/$in/$exists filters, chaining, and snapshot/restore for transaction rollback. */
export class Fake {
  docs: any[] = [];
  private mk(d: any) { Object.defineProperty(d, 'toJSON', { value: () => ({ ...d }), enumerable: false, configurable: true }); return d; }
  ok(d: any, f: Record<string, any>): boolean {
    return Object.entries(f).every(([k, v]) => {
      if (k === '$or') return (v as any[]).some(x => this.ok(d, x));
      if (k.includes('.') && !(k in d)) return valuesAt(d, k).some(x => this.ok({ x }, { x: v }));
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
    const q: any = { session: () => q, select: () => q, lean: async () => get(), sort: () => q, skip: () => q, limit: () => q, collation: () => q, then: (res: any, rej: any) => Promise.resolve(get()).then(res, rej) };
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
    for (const k of Object.keys(u.$unset ?? {})) this.path(d, k, (o, l) => { delete o[l]; });
    for (const [k, v] of Object.entries<any>(u.$push ?? {})) {
      const by = v?.$sort && Object.entries<any>(v.$sort)[0], list = [...(d[k] ?? []), ...(v?.$each ?? [v])];
      if (by) list.sort((a, b) => (+a[by[0]] - +b[by[0]]) * by[1]);
      d[k] = v?.$slice < 0 ? list.slice(v.$slice) : list;
    }
    for (const [k, v] of Object.entries<any>(u.$addToSet ?? {})) d[k] = [...new Set([...(d[k] ?? []), ...(v?.$each ?? [v])])];
    for (const [k, v] of Object.entries<any>(u.$pull ?? {})) d[k] = (d[k] ?? []).filter((x: any) => !this.ok(x, v));
  }
  /** `$set: { 'list.$': x }` changes the entry that the filter found, as MongoDB does. */
  private positional(d: any, f: any, u: any) {
    const set: any = {};
    for (const [k, v] of Object.entries(u.$set ?? {})) {
      if (!k.endsWith('.$')) { set[k] = v; continue; }
      const list = k.slice(0, -2), cond = Object.entries(f).find(([x]) => x.startsWith(`${list}.`))!, i = d[list].findIndex((e: any) => this.ok(e, { [cond[0].slice(list.length + 1)]: cond[1] }));
      d[list] = d[list].map((e: any, n: number) => (n === i ? v : e));
    }
    return { ...u, $set: set };
  }
  async findOneAndUpdate(f: any, u: any, o: any = {}) {
    let d = this.docs.find(x => this.ok(x, f));
    if (!d && o.upsert) { d = this.mk({ _id: f._id ?? new Types.ObjectId(), ...Object.fromEntries(Object.entries(f).filter(([k, v]) => !k.startsWith('$') && !(v && typeof v === 'object' && !(v instanceof Types.ObjectId) && !(v instanceof Date)))), ...(u.$setOnInsert ?? {}) }); this.docs.push(d); }
    if (!d) return null; this.apply(d, u); return d;
  }
  findByIdAndUpdate(id: any, u: any, o: any = {}) { return this.findOneAndUpdate({ _id: id }, u, o); }
  async deleteMany(f: any = {}) { const before = this.docs.length; this.docs = this.docs.filter(d => !this.ok(d, f)); return { deletedCount: before - this.docs.length }; }
  async insertMany(arr: any[]) { return this.createMany(arr); }
  async deleteOne(f: any) { const i = this.docs.findIndex(x => this.ok(x, f)); if (i >= 0) this.docs.splice(i, 1); return { deletedCount: i >= 0 ? 1 : 0 }; }
  async updateMany(f: any, u: any) { this.docs.filter(x => this.ok(x, f)).forEach(d => this.apply(d, u)); return {}; }
  async updateOne(f: any, u: any, o: any = {}) {
    let d = this.docs.find(x => this.ok(x, f));
    if (!d && o.upsert) { d = this.mk({ _id: new Types.ObjectId(), ...Object.fromEntries(Object.entries(f).filter(([k]) => !k.startsWith('$'))), ...(u.$setOnInsert ?? {}) }); this.docs.push(d); }
    if (d) this.apply(d, this.positional(d, f, u)); return { matchedCount: d ? 1 : 0 };
  }
  snapshot() { return this.docs.map(d => ({ ...d })); }
  restore(s: any[]) { this.docs = s.map(d => this.mk({ ...d })); }
}

/** A connection whose transaction() rolls every registered collection back if the callback throws — like MongoDB does. */
export const fakeConn = (...own: Fake[]) => {
  const entries = new Fake(), cols = [...own, entries];            // the collection behind saveOnce()
  (entries as any).insertOne = async (d: any) => { if (entries.docs.some(x => String(x._id) === String(d._id))) throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 }); await entries.create(d); };
  return {
    entries, collection: () => entries,
    transaction: async (fn: (s: any) => Promise<any>) => {
      const snaps = cols.map(c => c.snapshot());
      try { return await fn({}); } catch (e) { cols.forEach((c, i) => c.restore(snaps[i])); throw e; }
    },
  };
};
