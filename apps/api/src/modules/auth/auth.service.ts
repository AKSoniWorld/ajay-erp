import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'crypto';
import { isValidObjectId } from 'mongoose';
import { env } from '../../config';
import { AuditService } from '../audit/audit.service';
import { RefreshToken, UsersService } from '../users/users.service';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
/** One login on this many devices or browsers at once. The one that was not used for the longest time is signed out first. */
const MAX_SESSIONS = 10;
/** A code that was replaced this recently is still accepted: two tabs or two requests renewed at the same moment. */
const GRACE_MS = 2 * 60_000;
const KEEP_OLD = 6;

interface SessionUser { _id: unknown; name: string; role: string; branchIds: unknown[] }

@Injectable()
export class AuthService {
  constructor(private users: UsersService, private jwt: JwtService, private audit: AuditService) {}

  async login(mobile: string, password: string, ip?: string) {
    const user = await this.users.findByMobileWithSecrets(mobile);
    const ok = !!user && user.active && (await argon2.verify(user.passwordHash, password));
    if (!ok) {
      await this.audit.log({ action: 'LOGIN_FAILED', entity: 'Auth', entityId: user ? String(user._id) : undefined, after: { mobile }, ip });
      throw new UnauthorizedException('Invalid credentials');
    }
    await this.audit.log({ actorId: String(user._id), role: user.role, action: 'LOGIN', entity: 'Auth', entityId: String(user._id), ip });
    return this.issue(user);
  }

  /**
   * Each device has its own session with its own rotating code. A renewal replaces the code; the device may not get the answer (weak
   * internet), so it can come back with the code it used last. That one stays valid until its replacement is used.
   *
   * Any older code coming back means that two parties hold copies of the same session. Then this session ends - only this one: the user's
   * other devices stay signed in. A code we do not know (the session was dropped or signed out) is simply refused.
   */
  async refresh(token: string, ip?: string) {
    const dot = token.indexOf('.');
    const id = token.slice(0, dot), raw = token.slice(dot + 1);
    if (dot < 0 || !isValidObjectId(id)) throw new UnauthorizedException();
    const hash = sha256(raw);
    for (let attempt = 0; attempt < 5; attempt++) {                       // another renewal of this session may finish in between: look again
      const user = await this.users.findByIdWithSecrets(id);
      if (!user || !user.active) throw new UnauthorizedException();
      const now = new Date(), sessions = (user.refreshTokens ?? []) as RefreshToken[];
      const s = sessions.find(t => t.hash === hash || t.prev === hash || (t.old ?? []).some(o => o.hash === hash));
      if (!s) throw new UnauthorizedException();
      const old = (s.old ?? []).find(o => o.hash === hash);
      if (old && s.prev !== hash && now.getTime() - new Date(old.at).getTime() > GRACE_MS) {
        await this.users.endSession(id, s.hash);
        await this.audit.log({ actorId: id, action: 'REFRESH_REUSE_DETECTED', entity: 'Auth', entityId: id, ip });
        throw new UnauthorizedException('Session revoked');
      }
      if (new Date(s.expiresAt) < now) { await this.users.endSession(id, s.hash); throw new UnauthorizedException(); }
      const fresh = this.newCode();
      const older = [s.prev, s.hash].filter(h => h && h !== hash).map(h => ({ hash: h!, at: now }));     // the code before this one, or a replacement that never arrived
      const next: RefreshToken = { hash: fresh.hash, expiresAt: this.expiry(), prev: hash,
        old: [...(s.old ?? []).filter(o => o.hash !== hash).map(o => ({ hash: o.hash, at: o.at })), ...older].slice(-KEEP_OLD) };
      if (await this.users.replaceSession(id, s.hash, next)) return this.answer(user, fresh.raw);
    }
    throw new ServiceUnavailableException('Please try again');            // not a sign-out: the device keeps its session and tries later
  }

  async logout(token: string) {
    const dot = token.indexOf('.');
    const id = token.slice(0, dot);
    if (dot < 0 || !isValidObjectId(id)) return;
    await this.users.endSession(id, sha256(token.slice(dot + 1)));
  }

  private newCode() { const raw = randomBytes(48).toString('base64url'); return { raw, hash: sha256(raw) }; }
  private expiry() { return new Date(Date.now() + env.REFRESH_TTL_DAYS * 86_400_000); }

  /** A new session for a sign-in. */
  private async issue(user: SessionUser) {
    const { raw, hash } = this.newCode();
    await this.users.addSession(String(user._id), { hash, expiresAt: this.expiry() }, MAX_SESSIONS);
    return this.answer(user, raw);
  }

  private answer(user: SessionUser, raw: string) {
    const id = String(user._id);
    const accessToken = this.jwt.sign({ sub: id, role: user.role, name: user.name, branchIds: user.branchIds.map(String) });
    return { accessToken, refreshToken: `${id}.${raw}`, expiresIn: env.ACCESS_TTL };
  }
}
