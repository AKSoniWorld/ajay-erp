import { BadRequestException, ForbiddenException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { saveOnce } from '../../common/utils/once';
import { BranchesService } from '../branches/branches.service';
import { BulkService, fineMgOf, lotPurity } from '../bulk/bulk.service';
import { DayBookService } from '../daybook/daybook.service';
import { RawInventoryService } from '../exchange/raw-inventory.service';
import { NumberingService } from '../numbering/numbering.service';
import { CreateJobDto, CreateKarigarDto, IssueMetalDto, JobListQueryDto, KarigarListQueryDto, KarigarStockQueryDto, PayKarigarDto, ReceiveGoodsDto, ReturnMetalDto, UpdateKarigarDto } from './dto/karigar.dto';
import { Karigar, KarigarJob, KarigarLedger, KarigarStock } from './karigar.schema';

const oid = (s: any) => new Types.ObjectId(String(s));
export const istDay = (d = new Date()) => new Date(d.getTime() + 19_800_000).toISOString().slice(0, 10);

/** Wastage of a job per metal, in fine mg: given − finished goods back − unused metal back. Positive = lost in the work. */
export function jobWastage(job: Pick<KarigarJob, 'GOLD' | 'SILVER'>) {
  const w = (m: { issuedFineMg: number; receivedFineMg: number; returnedFineMg: number }) => {
    const lost = m.issuedFineMg - m.receivedFineMg - m.returnedFineMg;
    return { lostFineMg: lost, pct: m.issuedFineMg > 0 ? Math.round((lost / m.issuedFineMg) * 10_000) / 100 : 0 };
  };
  return { GOLD: w(job.GOLD), SILVER: w(job.SILVER) };
}

/**
 * Karigar job work.
 *  - Metal is ISSUED to a karigar for a job (optionally straight out of the branch's raw-metal stock); finished goods are RECEIVED
 *    (optionally into a combined stock lot) with the labour charge; unused metal is RETURNED; labour is PAID.
 *  - Everything is measured in FINE weight, so different purities add up; what is missing at the end is the wastage.
 *  - Balances change only here, with the immutable ledger entry written in the same transaction.
 */
@Injectable()
export class KarigarService implements OnModuleInit {
  constructor(
    @InjectModel(Karigar.name) private karigars: Model<Karigar>,
    @InjectModel(KarigarJob.name) private jobs: Model<KarigarJob>,
    @InjectModel(KarigarLedger.name) private ledger: Model<KarigarLedger>,
    @InjectModel(KarigarStock.name) private holdings: Model<KarigarStock>,
    @InjectConnection() private conn: Connection,
    private raw: RawInventoryService, private bulk: BulkService, private numbering: NumberingService, private branches: BranchesService, private dayBook: DayBookService,
  ) {}

  /** Labour paid to karigars is money out: it shows in the day book and the cash report. */
  onModuleInit() {
    this.dayBook.register('karigar', async q => (await this.ledger.find({ branchId: { $in: q.branchIds }, kind: 'PAYMENT', mode: { $exists: true }, at: { $gte: q.from, $lt: q.to } }).lean())
      .map(l => ({ at: l.at, source: 'KARIGAR', label: 'Karigar payment', voucherNo: l.voucherNo, party: undefined, narration: l.note, mode: l.mode!, direction: 'OUT' as const, amountPaise: Math.abs(l.cashPaise), branchId: String(l.branchId), refId: String(l._id) })));
  }

  private assertBranch(user: AuthUser, branchId: any) {
    if (user.role !== 'ADMIN' && !user.branchIds.includes(String(branchId))) throw new ForbiddenException('Branch access denied');
  }

  // ---------- master ----------
  create(dto: CreateKarigarDto, user: AuthUser) { return this.karigars.create({ ...dto, createdBy: oid(user.id) }); }
  async update(id: string, dto: UpdateKarigarDto) {
    const k = await this.karigars.findByIdAndUpdate(id, { $set: dto }, { new: true });
    if (!k) throw new NotFoundException('Karigar not found'); return k;
  }
  async list(q: KarigarListQueryDto) {
    const f: Record<string, any> = {};
    if (q.q) f.name = new RegExp(q.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const [items, total] = await Promise.all([this.karigars.find(f).sort({ name: 1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(), this.karigars.countDocuments(f)]);
    return { items, total, page: q.page, limit: q.limit };
  }
  async get(id: string) {
    const k = await this.karigars.findById(id).lean();
    if (!k) throw new NotFoundException('Karigar not found');
    const [open, entries, held] = await Promise.all([this.jobs.countDocuments({ karigarId: k._id, status: 'OPEN' }), this.ledger.find({ karigarId: k._id }).sort({ at: -1, _id: -1 }).limit(100).lean(), this.holdings.find({ karigarId: k._id }).lean()]);
    return { ...k, openJobs: open, ledger: entries, holdings: held.filter(h => h.netMg !== 0 || h.fineMg !== 0) };
  }

  // ---------- jobs ----------
  async createJob(dto: CreateJobDto, user: AuthUser) {
    this.assertBranch(user, dto.branchId); await this.branches.assertAllExist([dto.branchId]);
    const k = await this.activeKarigar(dto.karigarId);
    return saveOnce(this.conn, 'karigar-job', dto, session => this.openIn({ karigarId: k._id, branchId: dto.branchId, description: dto.description, dueDate: dto.dueDate }, user, session));
  }
  private async activeKarigar(id: string) {
    const k = await this.karigars.findById(id).lean();
    if (!k || !k.active) throw new BadRequestException('Karigar not found or inactive');
    return k;
  }
  private async openIn(i: { karigarId: any; branchId: any; description: string; dueDate?: string; orderId?: any; orderNo?: string }, user: AuthUser, session: ClientSession) {
    const jobNo = await this.numbering.next(String(i.branchId), 'KJ', session);
    const [job] = await this.jobs.create([{ jobNo, karigarId: i.karigarId, branchId: oid(i.branchId), description: i.description, dueDate: i.dueDate, ...(i.orderId && { orderId: oid(i.orderId), orderNo: i.orderNo }), status: 'OPEN', createdBy: oid(user.id) }], { session });
    return job;
  }

  // ---------- jobs of custom orders: always inside the order's own transaction ----------
  /** The work is given to this karigar. */
  async openForOrder(o: { _id: any; orderNo: string; branchId: any }, i: { karigarId: string; description: string; dueDate?: string }, user: AuthUser, session: ClientSession) {
    const k = await this.activeKarigar(i.karigarId);
    return { job: await this.openIn({ ...i, karigarId: k._id, branchId: o.branchId, orderId: o._id, orderNo: o.orderNo }, user, session), karigar: k.name };
  }
  /** The finished piece is back with its labour. It leaves the karigar's stock and waits for its bill; it never becomes stock of the shop. Other goods from this job can come in after it. */
  async receiveForOrder(jobId: any, i: { metal: 'GOLD' | 'SILVER'; karat?: number; purityPct?: number; netMg: number; labourPaise?: number; note?: string; close?: boolean }, user: AuthUser, session: ClientSession) {
    const j = await this.openJob(String(jobId), user, session), { purity, fineMg } = this.fineOf(i);
    await this.apply(j, { kind: 'RECEIPT', metal: i.metal, purityPct: purity, netMg: i.netMg, fineMg: -fineMg, cashPaise: i.labourPaise ?? 0, note: i.note }, user, session);
    await this.jobs.updateOne({ _id: j._id }, { $set: { pieceBack: true } }, { session });
    if (i.close) await this.shut(String(jobId), user, session);
  }
  /** The piece goes back to the karigar (to be changed, or because its weight was typed wrongly): its weight and its labour are taken back. */
  async giveBackForOrder(o: { _id: any; orderNo: string; branchId: any }, jobId: any, i: { metal: 'GOLD' | 'SILVER'; karat?: number; purityPct?: number; netMg: number; labourPaise?: number; note?: string }, user: AuthUser, session: ClientSession) {
    let j: any = await this.jobs.findById(jobId).session(session);
    if (!j) throw new NotFoundException('Job not found');
    if (j.status !== 'OPEN') j = await this.openIn({ karigarId: j.karigarId, branchId: o.branchId, description: j.description, orderId: o._id, orderNo: o.orderNo }, user, session);
    const { purity, fineMg } = this.fineOf(i);
    await this.apply(j, { kind: 'ISSUE', metal: i.metal, purityPct: purity, netMg: i.netMg, fineMg, cashPaise: -(i.labourPaise ?? 0), note: i.note }, user, session);
    await this.jobs.updateOne({ _id: j._id }, { $set: { pieceBack: false } }, { session });      // so the job cannot be closed over a piece he has again
    return j as KarigarJob & { _id: any };
  }
  /**
   * The order does not need this job any more. Nothing was given or everything is back: the job is closed. Otherwise there is metal to
   * settle: with `keep` the job stays open as an ordinary one, without it nothing is changed and `false` comes back.
   */
  async endForOrder(jobId: any, keep: boolean, session: ClientSession): Promise<boolean> {
    const j = await this.jobs.findById(jobId).session(session);
    if (!j || j.status !== 'OPEN') return true;
    const w = jobWastage(j), settled = !j.labourPaise && !w.GOLD.lostFineMg && !w.SILVER.lostFineMg;       // a piece that was ready and went back counts on both sides
    if (!settled && !keep) return false;
    await this.jobs.updateOne({ _id: j._id, status: 'OPEN' }, settled ? { $set: { status: 'CLOSED', closedAt: new Date(), wastage: { GOLD: 0, SILVER: 0 } } } : { $unset: { orderId: 1 } }, { session });
    return settled;
  }
  /** The order was corrected: his job says the same. */
  async renameForOrder(jobId: any, description: string, session: ClientSession) { await this.jobs.updateOne({ _id: jobId, status: 'OPEN' }, { $set: { description } }, { session }); }
  /** What the order's page shows of its job. */
  async brief(jobId: any) {
    const j = await this.jobs.findById(jobId).lean(), k = j && (await this.karigars.findById(j.karigarId).select('mobile').lean());
    return j && { jobId: String(j._id), jobNo: j.jobNo, status: j.status, dueDate: j.dueDate, openFineMg: jobWastage(j).GOLD.lostFineMg + jobWastage(j).SILVER.lostFineMg, mobile: k?.mobile };
  }

  async listJobs(q: JobListQueryDto, user: AuthUser) {
    const f: Record<string, any> = {};
    if (q.karigarId) f.karigarId = oid(q.karigarId);
    if (q.branchId) { this.assertBranch(user, q.branchId); f.branchId = oid(q.branchId); } else if (user.role !== 'ADMIN') f.branchId = { $in: user.branchIds.map(oid) };
    if (q.status) f.status = q.status;
    const [items, total] = await Promise.all([this.jobs.find(f).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(), this.jobs.countDocuments(f)]);
    const ks = await this.karigars.find({ _id: { $in: [...new Set(items.map(j => String(j.karigarId)))].map(oid) } }).select('name').lean();
    const name = new Map(ks.map(k => [String(k._id), k.name]));
    return { items: items.map(j => ({ ...j, karigarName: name.get(String(j.karigarId)), wastage: j.wastage ?? undefined, summary: jobWastage(j) })), total, page: q.page, limit: q.limit };
  }

  async getJob(id: string, user: AuthUser) {
    const j = await this.jobs.findById(id).lean();
    if (!j) throw new NotFoundException('Job not found');
    this.assertBranch(user, j.branchId);
    const [k, entries] = await Promise.all([this.karigars.findById(j.karigarId).select('name mobile').lean(), this.ledger.find({ jobId: j._id }).sort({ at: 1, _id: 1 }).lean()]);
    return { ...j, karigar: k, ledger: entries, summary: jobWastage(j) };
  }

  /** Loads an OPEN job the user may touch. */
  private async openJob(id: string, user: AuthUser, session: ClientSession) {
    const j = await this.jobs.findById(id).session(session);
    if (!j) throw new NotFoundException('Job not found');
    this.assertBranch(user, j.branchId);
    if (j.status !== 'OPEN') throw new BadRequestException(`${j.jobNo} is closed`);
    return j;
  }
  private fineOf(m: { metal: 'GOLD' | 'SILVER'; karat?: number; purityPct?: number; netMg: number }) {
    const purity = lotPurity(m as any);
    return { purity, fineMg: fineMgOf(m.netMg, purity) };
  }

  /** Metal given to the karigar. */
  issue(jobId: string, dto: IssueMetalDto, user: AuthUser) {
    return saveOnce(this.conn, `karigar-issue:${jobId}`, dto, async session => {
      const j = await this.openJob(jobId, user, session), { purity, fineMg } = this.fineOf(dto);
      if (dto.fromRawStock) await this.raw.move({ branchId: String(j.branchId), metal: dto.metal, type: 'MELT_OUT', netMg: -dto.netMg, fineMg: -fineMg, refType: 'KARIGAR', refId: String(j._id), note: `Issued to karigar for ${j.jobNo}`, actorId: user.id }, session);
      await this.apply(j, { kind: 'ISSUE', metal: dto.metal, purityPct: purity, netMg: dto.netMg, fineMg, cashPaise: 0, note: dto.note }, user, session);
      return this.getJobTx(jobId, session);
    });
  }

  /** Finished goods back (+ labour). With createLot they become a combined stock lot at the branch. */
  async receive(jobId: string, dto: ReceiveGoodsDto, user: AuthUser) {
    return saveOnce(this.conn, `karigar-receive:${jobId}`, dto, async session => {
      const j = await this.openJob(jobId, user, session), { purity, fineMg } = this.fineOf(dto);
      if (j.orderId && !j.pieceBack) throw new BadRequestException(`${j.jobNo} is for the custom order ${j.orderNo}. Open the order and press “Ready”: the piece is kept for that customer and does not go into stock.`);
      // finished goods always enter the branch's stock (as a combined lot to be itemised): they leave the karigar's stock and appear in the shop's in the same step
      const lot = await this.bulk.createLot({ branchId: String(j.branchId), metal: dto.metal, karat: dto.metal === 'GOLD' ? dto.karat : undefined, purityPct: dto.purityPct, categoryId: dto.categoryId, pieces: dto.pieces, netMg: dto.netMg,
        description: `From karigar job ${j.jobNo}` }, user, session, { kind: 'KARIGAR', karigarId: String(j.karigarId), jobId: String(j._id) }, `Karigar job ${j.jobNo}`);
      const lotNo = lot.lotNo;
      await this.apply(j, { kind: 'RECEIPT', metal: dto.metal, purityPct: purity, netMg: dto.netMg, fineMg: -fineMg, cashPaise: dto.labourPaise ?? 0, lotNo, note: dto.note }, user, session);
      return this.getJobTx(jobId, session);
    });
  }

  /** Unused metal handed back by the karigar (optionally into raw stock). */
  returnMetal(jobId: string, dto: ReturnMetalDto, user: AuthUser) {
    return saveOnce(this.conn, `karigar-return:${jobId}`, dto, async session => {
      const j = await this.openJob(jobId, user, session), { purity, fineMg } = this.fineOf(dto);
      if (dto.toRawStock) await this.raw.move({ branchId: String(j.branchId), metal: dto.metal, type: 'ADJUST', netMg: dto.netMg, fineMg, refType: 'KARIGAR', refId: String(j._id), note: `Returned by karigar for ${j.jobNo}`, actorId: user.id }, session);
      await this.apply(j, { kind: 'RETURN', metal: dto.metal, purityPct: purity, netMg: dto.netMg, fineMg: -fineMg, cashPaise: 0, note: dto.note }, user, session);
      return this.getJobTx(jobId, session);
    });
  }

  /** Writes the ledger line and moves the karigar balance and the job totals together. */
  private async apply(j: KarigarJob & { _id: any }, e: { kind: 'ISSUE' | 'RECEIPT' | 'RETURN'; metal: 'GOLD' | 'SILVER'; purityPct: number; netMg: number; fineMg: number; cashPaise: number; lotNo?: string; note?: string }, user: AuthUser, session: ClientSession) {
    const field = e.metal === 'GOLD' ? 'fineGoldMg' : 'fineSilverMg', key = e.kind === 'ISSUE' ? 'issuedFineMg' : e.kind === 'RECEIPT' ? 'receivedFineMg' : 'returnedFineMg';
    const upd = await this.jobs.findOneAndUpdate({ _id: j._id, status: 'OPEN' }, { $inc: { [`${e.metal}.${key}`]: Math.abs(e.fineMg), labourPaise: e.cashPaise } }, { new: true, session });
    if (!upd) throw new BadRequestException(`${j.jobNo} was closed while saving`);
    await this.karigars.updateOne({ _id: j.karigarId }, { $inc: { [field]: e.fineMg, cashPaise: e.cashPaise } }, { session });
    await this.ledger.create([{ karigarId: j.karigarId, jobId: j._id, jobNo: j.jobNo, branchId: j.branchId, kind: e.kind, metal: e.metal, purityPct: e.purityPct, netMg: e.netMg, fineMg: e.fineMg, cashPaise: e.cashPaise, lotNo: e.lotNo, note: e.note, createdBy: oid(user.id) }], { session });
    // the karigar's own stock register: + what was issued, − goods received and metal returned (net weight and fine weight, by purity)
    await this.holdings.updateOne({ karigarId: j.karigarId, branchId: j.branchId, metal: e.metal, purityPct: e.purityPct }, { $inc: { netMg: e.kind === 'ISSUE' ? e.netMg : -e.netMg, fineMg: e.fineMg } }, { upsert: true, session });
  }
  private async getJobTx(id: string, session: ClientSession) { const j = await this.jobs.findById(id).session(session).lean(); return { ...j, summary: jobWastage(j as any) }; }

  /** Closes the job and fixes the wastage. */
  closeJob(jobId: string, user: AuthUser) { return this.conn.transaction(session => this.shut(jobId, user, session)); }
  private async shut(jobId: string, user: AuthUser, session: ClientSession) {
    const j = await this.openJob(jobId, user, session), s = jobWastage(j);
    if (j.orderId && !j.pieceBack)
      throw new BadRequestException(`${j.jobNo} is for the custom order ${j.orderNo}, whose piece is not back yet. Open the order: press “Ready” when it is, or cancel the order.`);
    const upd = await this.jobs.findOneAndUpdate({ _id: j._id, status: 'OPEN' }, { $set: { status: 'CLOSED', closedAt: new Date(), wastage: { GOLD: s.GOLD.lostFineMg, SILVER: s.SILVER.lostFineMg } } }, { new: true, session });
    if (!upd) throw new BadRequestException('Job already closed');
    return { ...upd.toJSON(), summary: s };
  }

  /** Labour paid (money out). May be an advance: the karigar balance can go negative. */
  async pay(karigarId: string, dto: PayKarigarDto, user: AuthUser) {
    this.assertBranch(user, dto.branchId);
    return saveOnce(this.conn, `karigar-payment:${karigarId}`, dto, async session => {
      const k = await this.karigars.findOneAndUpdate({ _id: oid(karigarId) }, { $inc: { cashPaise: -dto.amountPaise } }, { new: true, session });
      if (!k) throw new NotFoundException('Karigar not found');
      const job = dto.jobId ? await this.jobs.findOne({ _id: oid(dto.jobId), karigarId: k._id }).session(session) : null;
      if (dto.jobId && !job) throw new BadRequestException('That job does not belong to this karigar');
      const voucherNo = await this.numbering.next(dto.branchId, 'KP', session);
      await this.ledger.create([{ karigarId: k._id, jobId: job?._id, jobNo: job?.jobNo, branchId: oid(dto.branchId), kind: 'PAYMENT', cashPaise: -dto.amountPaise, mode: dto.mode, voucherNo, note: dto.note, createdBy: oid(user.id) }], { session });
      return k;
    });
  }

  // ---------- the karigar stock register ----------
  /** Metal held by karigars, by karigar / branch / metal / purity (zero rows left out), with totals per metal. Separate from shop stock. */
  async stock(q: KarigarStockQueryDto, user: AuthUser) {
    const f: Record<string, any> = {};
    if (q.branchId) { this.assertBranch(user, q.branchId); f.branchId = oid(q.branchId); } else if (user.role !== 'ADMIN') f.branchId = { $in: user.branchIds.map(oid) };
    if (q.karigarId) f.karigarId = oid(q.karigarId);
    const rows = (await this.holdings.find(f).lean()).filter(h => h.netMg !== 0 || h.fineMg !== 0);
    const names = new Map((await this.karigars.find({ _id: { $in: [...new Set(rows.map(r => String(r.karigarId)))].map(oid) } }).select('name').lean()).map(k => [String(k._id), k.name]));
    const tot = (m: 'GOLD' | 'SILVER') => rows.filter(r => r.metal === m).reduce((s, r) => ({ netMg: s.netMg + r.netMg, fineMg: s.fineMg + r.fineMg }), { netMg: 0, fineMg: 0 });
    return { items: rows.map(r => ({ karigarId: String(r.karigarId), karigar: names.get(String(r.karigarId)) ?? '', branchId: String(r.branchId), metal: r.metal, purityPct: r.purityPct, netMg: r.netMg, fineMg: r.fineMg }))
      .sort((a, b) => a.karigar.localeCompare(b.karigar) || a.metal.localeCompare(b.metal) || b.purityPct - a.purityPct), totals: { GOLD: tot('GOLD'), SILVER: tot('SILVER') } };
  }

  /** Admin: rebuild the register from the ledger (the ledger is the truth). Safe to run any time. */
  async rebuildStock() {
    const rows = await this.ledger.find({ kind: { $in: ['ISSUE', 'RECEIPT', 'RETURN'] } }).select('karigarId branchId metal purityPct netMg fineMg kind').lean();
    const sums = new Map<string, any>();
    for (const r of rows) { const k = `${r.karigarId}|${r.branchId}|${r.metal}|${r.purityPct}`, s = sums.get(k) ?? { karigarId: r.karigarId, branchId: r.branchId, metal: r.metal, purityPct: r.purityPct, netMg: 0, fineMg: 0 };
      s.netMg += r.kind === 'ISSUE' ? (r.netMg ?? 0) : -(r.netMg ?? 0); s.fineMg += r.fineMg ?? 0; sums.set(k, s); }
    await this.holdings.deleteMany({});
    if (sums.size) await this.holdings.insertMany([...sums.values()]);
    return { rebuilt: sums.size };
  }

  /** Reminders: open jobs past their due date. */
  async overdueJobs(branchIds: Types.ObjectId[] | undefined, today: string) {
    const f: Record<string, any> = { status: 'OPEN', dueDate: { $lte: today } };
    if (branchIds) f.branchId = { $in: branchIds };
    const js = await this.jobs.find(f).sort({ dueDate: 1 }).limit(100).lean();
    const ks = await this.karigars.find({ _id: { $in: js.map(j => j.karigarId) } }).select('name').lean();
    const name = new Map(ks.map(k => [String(k._id), k.name]));
    return js.map(j => ({ jobId: String(j._id), jobNo: j.jobNo, karigar: name.get(String(j.karigarId)) ?? '', description: j.description, dueDate: j.dueDate!, branchId: String(j.branchId) }));
  }
}
