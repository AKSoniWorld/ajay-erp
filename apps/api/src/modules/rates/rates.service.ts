import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { indianDay } from '@ajay/shared';
import { BranchesService } from '../branches/branches.service';
import { Metal, Rate, RateKind } from './rate.schema';
import { ClearBranchRateDto, RateHistoryQueryDto, SetBranchRateDto, SetRateDto } from './dto/rate.dto';

const MAX_UNCONFIRMED_CHANGE = 0.10; // >10% move needs explicit confirmation (fat-finger guard)

/** GOLD_22K, GOLD_18K or SILVER — the key POS pricing uses to pick a rate. */
export const gradeKey = (metal: Metal, karat?: number) => (metal === 'GOLD' ? `GOLD_${karat}K` : 'SILVER');
const GRADES: { key: string; metal: Metal; karat?: number }[] = [
  { key: 'GOLD_24K', metal: 'GOLD', karat: 24 }, { key: 'GOLD_22K', metal: 'GOLD', karat: 22 }, { key: 'GOLD_18K', metal: 'GOLD', karat: 18 }, { key: 'SILVER', metal: 'SILVER' },
];

export type RateSource = 'GLOBAL' | 'BRANCH';
export interface EffectiveRate { rateId: string; ratePerGramPaise: number; source: RateSource }

/**
 * Rate hierarchy
 *  1. Head-office (admin) rate — rows with no branchId. Default for every branch.
 *  2. Branch override — rows with a branchId, SALE rates only. Beats the head-office rate for that branch until the owner
 *     removes it (an `inherit` row); it never touches any other branch.
 *  3. A branch with no override (or with its latest row being `inherit`) uses the latest head-office rate.
 * Every row is kept (append-only), so any past moment can be re-priced and finalized invoices keep their own snapshot.
 */
@Injectable()
export class RatesService {
  constructor(@InjectModel(Rate.name) private model: Model<Rate>, private branches: BranchesService) {}

  private filter(metal: Metal, kind: RateKind, karat?: number, asOf?: Date) {
    const f: Record<string, any> = metal === 'GOLD' ? { metal, kind, karat } : { metal, kind };
    if (asOf) f.at = { $lte: asOf };
    return f;
  }

  /** Latest head-office rate (no branch involved). */
  latestGlobal(metal: Metal, kind: RateKind, karat?: number, session?: ClientSession, asOf?: Date) {
    return this.model.findOne({ ...this.filter(metal, kind, karat, asOf), branchId: null }).sort({ at: -1, _id: -1 }).session(session ?? null).lean();
  }

  /**
   * The rate a branch actually uses: its own override if it has one, else the latest head-office rate.
   * With `asOf` = the rate that was in force at that moment (used for offline sales).
   * Without a branchId this is the head-office rate, exactly as before.
   */
  async latest(metal: Metal, kind: RateKind, karat?: number, session?: ClientSession, asOf?: Date, branchId?: string) {
    if (branchId && kind === 'SALE') {
      const own = await this.model.findOne({ ...this.filter(metal, kind, karat, asOf), branchId: new Types.ObjectId(branchId) })
        .sort({ at: -1, _id: -1 }).session(session ?? null).lean();
      if (own && !own.inherit) return { ...own, source: 'BRANCH' as RateSource };
    }
    const g = await this.latestGlobal(metal, kind, karat, session, asOf);
    return g ? { ...g, source: 'GLOBAL' as RateSource } : null;
  }

  /** Current sale rate per grade (sequential awaits: safe inside a transaction session). */
  currentSale(session?: ClientSession, asOf?: Date, branchId?: string) { return this.currentByKind('SALE', session, asOf, branchId); }

  async currentByKind(kind: RateKind, session?: ClientSession, asOf?: Date, branchId?: string) {
    const out: Record<string, EffectiveRate> = {};
    for (const g of GRADES) {
      const r = await this.latest(g.metal, kind, g.karat, session, asOf, branchId);
      if (r) out[g.key] = { rateId: String(r._id), ratePerGramPaise: r.ratePerGramPaise, source: r.source };
    }
    return out;
  }

  /** What the rate screens and the till show. For a branch, SALE cells say where the rate comes from and what head office has. */
  async current(branchId?: string) {
    const out: Record<string, Record<string, unknown>> = {};
    for (const g of GRADES) {
      out[g.key] = {};
      for (const k of ['SALE', 'EXCHANGE', 'MARKET'] as RateKind[]) {
        const r = await this.latest(g.metal, k, g.karat, undefined, undefined, branchId);
        if (!r) { out[g.key][k] = null; continue; }
        const cell: Record<string, unknown> = { id: r._id, ratePerGramPaise: r.ratePerGramPaise, at: r.at, source: r.source };
        if (branchId && r.source === 'BRANCH') {
          const h = await this.latestGlobal(g.metal, k, g.karat);
          if (h) cell.global = { ratePerGramPaise: h.ratePerGramPaise, at: h.at };
        }
        out[g.key][k] = cell;
      }
    }
    return out;
  }

  private guardLargeChange(prev: { ratePerGramPaise: number } | null | undefined, next: number, confirmed?: boolean) {
    if (!prev || confirmed) return;
    const change = Math.abs(next - prev.ratePerGramPaise) / prev.ratePerGramPaise;
    if (change > MAX_UNCONFIRMED_CHANGE)
      throw new BadRequestException('Rate changed by more than 10%. Re-submit with confirmLargeChange=true if this is correct.');
  }

  /** Admin: new head-office rate. Becomes the rate of every branch that has no override of its own. */
  async set(dto: SetRateDto, actorId: string) {
    if (dto.metal === 'GOLD' && !dto.karat) throw new BadRequestException('karat (22 or 18) is required for gold rates');
    const karat = dto.metal === 'GOLD' ? dto.karat : undefined; // silver has one rate, no purity
    this.guardLargeChange(await this.latestGlobal(dto.metal, dto.kind, karat), dto.ratePerGramPaise, dto.confirmLargeChange);
    const { confirmLargeChange, ...rest } = dto;
    return this.model.create({ ...rest, karat, setBy: new Types.ObjectId(actorId) });
  }

  /** Branch owner (or admin): this branch's own selling rate. Affects only this branch. */
  async setBranch(branchId: string, dto: SetBranchRateDto, actorId: string) {
    await this.branches.assertAllExist([branchId]);
    if (dto.metal === 'GOLD' && !dto.karat) throw new BadRequestException('karat (22 or 18) is required for gold rates');
    const karat = dto.metal === 'GOLD' ? dto.karat : undefined;
    this.guardLargeChange(await this.latest(dto.metal, 'SALE', karat, undefined, undefined, branchId), dto.ratePerGramPaise, dto.confirmLargeChange);
    const { confirmLargeChange, ...rest } = dto;
    return this.model.create({ ...rest, kind: 'SALE', karat, branchId: new Types.ObjectId(branchId), inherit: false, setBy: new Types.ObjectId(actorId) });
  }

  /** Branch goes back to the head-office rate. The history keeps both the override and this return. */
  async clearBranch(branchId: string, dto: ClearBranchRateDto, actorId: string) {
    await this.branches.assertAllExist([branchId]);
    if (dto.metal === 'GOLD' && !dto.karat) throw new BadRequestException('karat (22 or 18) is required for gold rates');
    const karat = dto.metal === 'GOLD' ? dto.karat : undefined;
    const own = await this.latest(dto.metal, 'SALE', karat, undefined, undefined, branchId);
    if (!own || own.source !== 'BRANCH') throw new BadRequestException('This branch has no rate of its own for that grade');
    const g = await this.latestGlobal(dto.metal, 'SALE', karat);
    if (!g) throw new BadRequestException('There is no head-office rate to go back to yet');
    return this.model.create({ metal: dto.metal, karat, kind: 'SALE', branchId: new Types.ObjectId(branchId), inherit: true,
      ratePerGramPaise: g.ratePerGramPaise, reason: dto.reason?.trim() || 'Back to head-office rate', setBy: new Types.ObjectId(actorId) });
  }

  /**
   * "The rates are the same today": writes every rate that was last set before today once more with today's date, so the reminder goes away
   * and the history shows that somebody looked. Head office's rates for the admin; with a branch, only that branch's own selling rates.
   */
  async sameToday(branchId: string | null, actorId: string, now = new Date()) {
    if (branchId) await this.branches.assertAllExist([branchId]);
    const today = indianDay(now), saved: { grade: string; kind: RateKind; ratePerGramPaise: number }[] = [];
    for (const g of GRADES) for (const kind of (branchId ? ['SALE'] : ['SALE', 'EXCHANGE', 'MARKET']) as RateKind[]) {
      const r: any = branchId ? await this.latest(g.metal, kind, g.karat, undefined, undefined, branchId) : await this.latestGlobal(g.metal, kind, g.karat);
      if (!r || (branchId && r.source !== 'BRANCH') || indianDay(r.at) >= today) continue;
      await this.model.create({ metal: g.metal, karat: g.karat, kind, ratePerGramPaise: r.ratePerGramPaise, reason: 'Unchanged today', setBy: new Types.ObjectId(actorId), ...(branchId && { branchId: new Types.ObjectId(branchId), inherit: false }) } as any);
      saved.push({ grade: g.key, kind, ratePerGramPaise: r.ratePerGramPaise });
    }
    return { saved };
  }

  async history(q: RateHistoryQueryDto) {
    const f: Record<string, unknown> = q.branchId ? { $or: [{ branchId: null }, { branchId: new Types.ObjectId(q.branchId) }] } : { branchId: null };
    if (q.metal) f.metal = q.metal;
    if (q.karat) f.karat = q.karat;
    if (q.kind) f.kind = q.kind;
    const [items, total] = await Promise.all([
      this.model.find(f).sort({ at: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
      this.model.countDocuments(f),
    ]);
    return { items, total, page: q.page, limit: q.limit };
  }
}
