import { afterEach, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { UnauthorizedException } from '@nestjs/common';
import { Types } from 'mongoose';
import { Fake } from './helpers/fake-collection';

/** The real sign-in and user services: when is a device signed out, and when must it stay signed in? */
let AuthService: any, UsersService: any;
beforeAll(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  ({ AuthService } = await import('../src/modules/auth/auth.service')); ({ UsersService } = await import('../src/modules/users/users.service'));
});
const RealDate = Date;
/** A clock the test can move. */
class Clock extends RealDate { constructor(...a: any[]) { if (a.length) super(...(a as [any])); else super(now); } static now() { return now; } }
const ID = new Types.ObjectId().toHexString();
let users: Fake, audit: string[], svc: any, now: number;
beforeEach(async () => {
  users = new Fake(); audit = []; now = RealDate.parse('2026-12-23T10:00:00Z'); (globalThis as any).Date = Clock;
  await users.create({ _id: new Types.ObjectId(ID), name: 'Ravi', role: 'STAFF', branchIds: [], active: true, refreshTokens: [] });
  svc = new AuthService(new UsersService(users as any, {} as any), { sign: () => 'jwt' }, { log: async (e: any) => { audit.push(e.action); } });
});
afterEach(() => { (globalThis as any).Date = RealDate; });
const user = () => users.docs[0];
const signIn = async (): Promise<string> => (await svc.issue(user())).refreshToken;
const renew = async (code: string): Promise<string> => (await svc.refresh(code)).refreshToken;
const later = (minutes: number) => { now += minutes * 60_000; };

describe('staying signed in', () => {
  it('a lost answer: the device asks again with its old code, also hours later and more than once; other devices are not touched', async () => {
    const phone = await signIn(), web = await signIn();
    await renew(phone); later(300); await renew(phone); later(300);
    const got = await renew(phone);
    later(15); await renew(got); await renew(web); expect(audit).toEqual([]); expect(user().refreshTokens).toHaveLength(2);
  });
  it('one login on several devices renewing at the same moment', async () => {
    let codes = await Promise.all(Array.from({ length: 8 }, signIn));
    for (let n = 0; n < 5; n++) { codes = await Promise.all(codes.map(renew)); later(15); }
    expect(user().refreshTokens).toHaveLength(8); expect(audit).toEqual([]);
  });
  it('two requests with the same code at the same moment both get in, and either answer can be used', async () => {
    const code = await signIn(), [a, b] = await Promise.all([renew(code), renew(code)]);
    const c = await renew(a); await expect(renew(b)).resolves.toBeTruthy(); await expect(renew(c)).resolves.toBeTruthy(); expect(audit).toEqual([]);
  });
  it('above ten devices the one that was not used for the longest time is signed out, nobody else', async () => {
    const first = await signIn(), codes: string[] = [];
    for (let n = 0; n < 9; n++) { later(1); codes.push(await signIn()); }
    later(1); const kept = await renew(first);                      // used just now, so it is not the oldest any more
    later(1); await signIn();
    await expect(renew(codes[0])).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(renew(kept)).resolves.toBeTruthy(); for (const c of codes.slice(1)) await expect(renew(c)).resolves.toBeTruthy();
  });
});

describe('ending a session', () => {
  it('a copied code used after the real device moved on ends that session only', async () => {
    const mine = await signIn(), other = await signIn(), second = await renew(mine); later(15);
    const third = await renew(second); later(15);
    await expect(renew(mine)).rejects.toThrow('Session revoked'); expect(audit).toEqual(['REFRESH_REUSE_DETECTED']);
    await expect(renew(third)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(renew(other)).resolves.toBeTruthy();
  });
  it('a copied code used before the device renews is noticed when the device comes back', async () => {
    const mine = await signIn(), second = await renew(mine);        // the device has `second`
    later(5); const thief = await renew(mine); later(5);            // somebody uses a copy of the older code
    await expect(renew(second)).rejects.toThrow('Session revoked'); await expect(renew(thief)).rejects.toBeInstanceOf(UnauthorizedException);
  });
  it('sign-out, also with a code whose replacement never arrived; unknown codes and switched-off users are refused', async () => {
    const a = await signIn(), b = await signIn(); await renew(b);
    await svc.logout(a); await svc.logout(b); expect(user().refreshTokens).toHaveLength(0);
    const c = await signIn(); await expect(renew(`${ID}.wrong`)).rejects.toBeInstanceOf(UnauthorizedException); await expect(renew(c)).resolves.toBeTruthy();
    user().active = false; await expect(renew(c)).rejects.toBeInstanceOf(UnauthorizedException);
  });
  it('codes saved by the previous version keep working', async () => {
    const { createHash } = await import('crypto');
    user().refreshTokens = [{ hash: createHash('sha256').update('old-code').digest('hex'), expiresAt: new Date(now + 86_400_000) }];
    await expect(renew(`${ID}.old-code`)).resolves.toBeTruthy();
  });
});
