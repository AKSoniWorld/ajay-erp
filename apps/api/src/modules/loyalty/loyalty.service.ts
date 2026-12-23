import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { formatINR } from '../../common/utils/money';
import { saveOnce } from '../../common/utils/once';
import { AdjustPointsDto, LoyaltyConfigDto } from './dto/loyalty.dto';
import { LoyaltyAccount, LoyaltyConfig, LoyaltyLedger } from './loyalty.schema';

const oid = (s: any) => new Types.ObjectId(String(s));
export const LOYALTY_DEFAULTS = { enabled: true, earnPointsPer100: 1, redeemPaisePerPoint: 100, minRedeemPoints: 100, maxRedeemPct: 20 };
export type LoyaltyRules = typeof LOYALTY_DEFAULTS;
/** Points earned on a bill: whole points only, nothing is rounded up. */
export const pointsFor = (taxablePaise: number, earnPer100: number) => Math.max(0, Math.floor((taxablePaise * earnPer100) / 10_000));

/**
 * Loyalty points. Earned when a bill is finalized (on its taxable value), used on a later bill as a settlement like a dairy or gold
 * adjustment: it reduces what is payable after tax, so GST and making charges are untouched. Every point movement is in an immutable ledger;
 * the balance is decremented with a guarded update, so points can never be spent twice or go below zero.
 */
@Injectable()
export class LoyaltyService {
  constructor(
    @InjectModel(LoyaltyAccount.name) private accounts: Model<LoyaltyAccount>,
    @InjectModel(LoyaltyLedger.name) private ledger: Model<LoyaltyLedger>,
    @InjectModel(LoyaltyConfig.name) private cfg: Model<LoyaltyConfig>,
    @InjectConnection() private conn: Connection,
  ) {}

  async rules(): Promise<LoyaltyRules> {
    const c: any = await this.cfg.findOne({ key: 'global' }).lean();
    const out: any = { ...LOYALTY_DEFAULTS };
    for (const k of Object.keys(LOYALTY_DEFAULTS)) if (c && c[k] !== undefined && c[k] !== null) out[k] = c[k];
    return out;
  }
  async updateRules(dto: LoyaltyConfigDto) {
    const $set: Record<string, unknown> = {}; for (const [k, v] of Object.entries(dto)) if (v !== undefined) $set[k] = v;
    await this.cfg.updateOne({ key: 'global' }, { $set, $setOnInsert: { key: 'global' } }, { upsert: true });
    return this.rules();
  }

  async balance(customerId: string, session?: ClientSession) {
    const a = await this.accounts.findOne({ customerId: oid(customerId) }).session(session ?? null).lean();
    const r = await this.rules();
    return { customerId, points: a?.points ?? 0, lifetimeEarned: a?.lifetimeEarned ?? 0, valuePaise: (a?.points ?? 0) * r.redeemPaisePerPoint, rules: r };
  }

  /** Draft-time check (no writes): may this customer use these points on a bill that is payable `payablePaise` before points? */
  async checkRedeem(points: number, customerId: string | undefined, payablePaise: number, session?: ClientSession) {
    if (!points) return { points: 0, valuePaise: 0 };
    const r = await this.rules();
    if (!r.enabled) throw new BadRequestException('Loyalty points are switched off');
    if (!customerId) throw new BadRequestException('Select the customer before using loyalty points');
    const a = await this.accounts.findOne({ customerId: oid(customerId) }).session(session ?? null).lean();
    if (points > (a?.points ?? 0)) throw new BadRequestException(`The customer has only ${a?.points ?? 0} points`);
    if (points < r.minRedeemPoints) throw new BadRequestException(`At least ${r.minRedeemPoints} points are needed to redeem`);
    const valuePaise = points * r.redeemPaisePerPoint, cap = Math.floor((Math.max(payablePaise, 0) * r.maxRedeemPct) / 100);
    if (valuePaise > cap) throw new BadRequestException(`Points can pay for at most ${r.maxRedeemPct}% of a bill: ${Math.floor(cap / r.redeemPaisePerPoint)} points (${formatINR(Math.floor(cap / r.redeemPaisePerPoint) * r.redeemPaisePerPoint)}) here`);
    return { points, valuePaise };
  }

  async previewEarn(taxablePaise: number, customerId?: string) {
    const r = await this.rules();
    return customerId && r.enabled ? pointsFor(taxablePaise, r.earnPointsPer100) : 0;
  }

  /** Inside the invoice transaction: take the points (guarded) and write the ledger line. */
  async redeem(i: { customerId: string; points: number; valuePaise: number; invoiceId: string; invoiceNumber: string; branchId: string; actorId: string }, session: ClientSession) {
    const upd = await this.accounts.findOneAndUpdate({ customerId: oid(i.customerId), points: { $gte: i.points } }, { $inc: { points: -i.points } }, { new: true, session });
    if (!upd) throw new BadRequestException('Loyalty points were already used or are no longer available');
    await this.ledger.create([{ customerId: upd.customerId, kind: 'REDEEM', points: -i.points, balanceAfter: upd.points, valuePaise: i.valuePaise, invoiceId: oid(i.invoiceId),
      invoiceNumber: i.invoiceNumber, branchId: oid(i.branchId), createdBy: oid(i.actorId) }], { session });
  }

  /** Inside the invoice transaction: credit the points this bill earned. */
  async earn(i: { customerId: string; taxablePaise: number; invoiceId: string; invoiceNumber: string; branchId: string; actorId: string }, session: ClientSession) {
    const r = await this.rules(), pts = r.enabled ? pointsFor(i.taxablePaise, r.earnPointsPer100) : 0;
    if (pts < 1) return 0;
    const a = await this.accounts.findOneAndUpdate({ customerId: oid(i.customerId) }, { $inc: { points: pts, lifetimeEarned: pts }, $setOnInsert: { customerId: oid(i.customerId) } }, { new: true, upsert: true, session });
    await this.ledger.create([{ customerId: a.customerId, kind: 'EARN', points: pts, balanceAfter: a.points, basePaise: i.taxablePaise, invoiceId: oid(i.invoiceId), invoiceNumber: i.invoiceNumber, branchId: oid(i.branchId), createdBy: oid(i.actorId) }], { session });
    return pts;
  }

  /** A credit note gives back the points that were used for the returned goods. */
  async giveBack(i: { customerId: string; points: number; valuePaise: number; invoiceId: string; creditNoteNumber: string; branchId: string; actorId: string }, session: ClientSession) {
    const a = await this.accounts.findOneAndUpdate({ customerId: oid(i.customerId) }, { $inc: { points: i.points }, $setOnInsert: { customerId: oid(i.customerId) } }, { new: true, upsert: true, session });
    await this.ledger.create([{ customerId: a.customerId, kind: 'REVERSE_REDEEM', points: i.points, balanceAfter: a.points, valuePaise: i.valuePaise, invoiceId: oid(i.invoiceId), invoiceNumber: i.creditNoteNumber,
      branchId: oid(i.branchId), note: 'Credit note', createdBy: oid(i.actorId) }], { session });
  }

  /** A credit note takes back the points that the returned goods had earned (as far as the customer still has them). */
  async reverseEarn(i: { customerId: string; points: number; invoiceId: string; creditNoteNumber: string; branchId: string; actorId: string }, session: ClientSession) {
    const pts = i.points;
    if (pts < 1) return 0;
    const a = await this.accounts.findOne({ customerId: oid(i.customerId) }).session(session).lean();
    const take = Math.min(pts, a?.points ?? 0);
    if (take < 1) return 0;
    const upd = await this.accounts.findOneAndUpdate({ customerId: oid(i.customerId), points: { $gte: take } }, { $inc: { points: -take } }, { new: true, session });
    if (!upd) return 0;
    await this.ledger.create([{ customerId: upd.customerId, kind: 'REVERSE_EARN', points: -take, balanceAfter: upd.points, invoiceId: oid(i.invoiceId), invoiceNumber: i.creditNoteNumber,
      branchId: oid(i.branchId), note: take < pts ? `Credit note: ${take} of ${pts} points taken back (the rest were already used)` : 'Credit note', createdBy: oid(i.actorId) }], { session });
    return take;
  }

  /** Admin correction (+ or −). Never below zero. */
  async adjust(dto: AdjustPointsDto, user: AuthUser) {
    if (!dto.points) throw new BadRequestException('Points cannot be zero');
    return saveOnce(this.conn, 'loyalty-adjust', dto, async session => {
      const upd = await this.accounts.findOneAndUpdate(
        { customerId: oid(dto.customerId), ...(dto.points < 0 && { points: { $gte: -dto.points } }) },
        { $inc: { points: dto.points, ...(dto.points > 0 && { lifetimeEarned: dto.points }) }, $setOnInsert: { customerId: oid(dto.customerId) } }, { new: true, upsert: dto.points > 0, session });
      if (!upd) throw new BadRequestException('The customer does not have that many points');
      await this.ledger.create([{ customerId: upd.customerId, kind: 'ADJUST', points: dto.points, balanceAfter: upd.points, note: dto.reason, createdBy: oid(user.id) }], { session });
      return this.balance(dto.customerId, session);
    });
  }

  async statement(customerId: string, page: number, limit: number) {
    const f = { customerId: oid(customerId) };
    const [items, total] = await Promise.all([this.ledger.find(f).sort({ at: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(), this.ledger.countDocuments(f)]);
    return { items, total, page, limit };
  }
}
