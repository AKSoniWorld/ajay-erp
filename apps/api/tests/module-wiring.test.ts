import 'reflect-metadata';
import { it, expect } from '@jest/globals';

it('every provider and controller in the app can be wired (no missing or circular dependencies)', async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  const { AppModule } = await import('../src/app.module');
  const meta = (t: any, k: string) => Reflect.getMetadata(k, t) ?? [];
  const norm = (m: any) => (m?.module ? { cls: m.module, dyn: m } : { cls: m, dyn: {} as any });
  const nameOf = (t: any) => (typeof t === 'function' ? t.name : typeof t === 'string' ? t : t?.toString?.() ?? String(t));
  const info = (m: any) => { const { cls, dyn } = norm(m); return { cls, imports: [...meta(cls, 'imports'), ...(dyn.imports ?? [])], providers: [...meta(cls, 'providers'), ...(dyn.providers ?? [])], exports: [...meta(cls, 'exports'), ...(dyn.exports ?? [])],
    controllers: [...meta(cls, 'controllers'), ...(dyn.controllers ?? [])], global: !!(dyn.global || Reflect.getMetadata('__module:global__', cls)) }; };
  const isMod = (x: any) => !!(x?.module || (typeof x === 'function' && (Reflect.getMetadata('providers', x) || Reflect.getMetadata('imports', x) || Reflect.getMetadata('exports', x) || Reflect.getMetadata('controllers', x))));
  const tok = (p: any) => (p?.provide ?? p);
  const exported = (m: any, seen = new Set<any>()): Set<any> => {
    const i = info(m), out = new Set<any>(); if (seen.has(i.cls)) return out; seen.add(i.cls);
    for (const e of i.exports) { if (isMod(e)) exported(e, seen).forEach(t => out.add(t)); else out.add(tok(e)); }
    return out;
  };
  const all = new Map<any, any>(); const walk = (m: any) => { const { cls } = norm(m); if (all.has(cls)) return; all.set(cls, m); info(m).imports.forEach((i: any) => i && walk(i)); }; walk(AppModule);
  const globals = new Set<any>(); for (const m of all.values()) if (info(m).global) exported(m).forEach(t => globals.add(t));
  const problems: string[] = []; let inspected = 0; const seenNew = new Set<string>();
  for (const m of all.values()) {
    const i = info(m), avail = new Set<any>([...globals, ...i.providers.map(tok)]);
    for (const imp of i.imports) if (imp) exported(imp).forEach(t => avail.add(t));
    for (const p of [...i.providers.filter((x: any) => typeof x === 'function'), ...i.controllers]) {
      inspected++; seenNew.add(p.name);
      const types: any[] = Reflect.getMetadata('design:paramtypes', p) ?? [], self: { index: number; param: any }[] = Reflect.getMetadata('self:paramtypes', p) ?? [];
      types.forEach((t, idx) => { const t2 = self.find(s => s.index === idx)?.param ?? t; if (t2 === undefined) problems.push(`${i.cls.name} → ${p.name}: parameter ${idx} is undefined (circular import?)`); else if (!avail.has(t2)) problems.push(`${i.cls.name} → ${p.name}: nothing provides ${nameOf(t2)}`); });
    }
  }
  // guard against a checker that silently inspects nothing: it must have seen the new feature services
  for (const n of ['MessagingService', 'DayBookService', 'LoyaltyService', 'HuidService', 'KarigarService', 'LoansService', 'RemindersService', 'BulkService', 'GoldService', 'PosService']) expect(seenNew.has(n)).toBe(true);
  expect(inspected).toBeGreaterThan(60);
  expect(problems).toEqual([]);
});
