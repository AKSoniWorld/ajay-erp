import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { formatINR } from '../../common/utils/money';
import { saveOnce } from '../../common/utils/once';
import { BranchesService } from '../branches/branches.service';
import { fineMgOf, lotPurity } from '../bulk/bulk.service';
import { CustomersService } from '../customers/customers.service';
import { RawInventoryService } from '../exchange/raw-inventory.service';
import { NumberingService } from '../numbering/numbering.service';
import { AdjustMetalDto, DepositMetalDto, RawTransferListQueryDto, TransferRawDto, WithdrawMetalDto } from './dto/metal.dto';
import { MetalAccount, MetalLedger, RawTransfer } from './metal.schema';

const oid = (s: any) => new Types.ObjectId(String(s));
const FIELD = { GOLD: 'goldFineMg', SILVER: 'silverFineMg' } as const;
/** Fine weight: the pure metal, which is what is owed and what is settled. */
const PURITY_24 = 100;

/**
 * The price of one gram of pure gold that a bill implies, taken from the bill's own gold rate (24K as is; 22K ÷ 0.916; 18K ÷ 0.75).
 * Metal taken from a customer's account on a bill is valued at this, so the customer is settled at the same rate as the bill.
 */
export function impliedFineRate(rates: Record<string, { ratePerGramPaise: number }>): number | undefined {
  for (const [key, purity] of [['GOLD_24K', 100], ['GOLD_22K', 91.6], ['GOLD_18K', 75]] as const) { const r = rates[key]?.ratePerGramPaise; if (r) return Math.round((r * 100) / purity); }
  return undefined;
}
export const metalValue = (fineMg: number, ratePerFineGramPaise: number) => Math.round((fineMg * ratePerFineGramPaise) / 1000);

/**
 * Metal-to-metal:
 *  - A customer METAL ACCOUNT holds pure gold / silver for the customer. Metal goes in (deposit) and out (withdraw) in any purity; the
 *    fine weight is what is kept, with an immutable statement and guarded balances.
 *  - On a jewellery bill the customer can pay with gold from the account: it is valued at the bill's own rate for pure gold and comes off
 *    what is payable after tax (like dairy / gold entitlement / loyalty), so GST and making charges are untouched.
 *  - Physical metal moves in and out of the branch's RAW METAL stock with it; raw metal can also be transferred between branches.
 */
@Injectable()
export class MetalService {
  constructor(
    @InjectModel(MetalAccount.name) private accounts: Model<MetalAccount>,
    @InjectModel(MetalLedger.name) private ledger: Model<MetalLedger>,
    @InjectModel(RawTransfer.name) private transfers: Model<RawTransfer>,
    @InjectConnection() private conn: Connection,
    private raw: RawInventoryService, private numbering: NumberingService, private branches: BranchesService, private customers: CustomersService,
  ) {}

  private assertBranch(user: AuthUser, branchId: any) {
    if (user.role !== 'ADMIN' && !user.branchIds.includes(String(branchId))) throw new ForbiddenException('Branch access denied');
  }

  async balance(customerId: string) {
    const a = await this.accounts.findOne({ customerId: oid(customerId) }).lean();
    return { customerId, goldFineMg: a?.goldFineMg ?? 0, silverFineMg: a?.silverFineMg ?? 0 };
  }

  /** Customer gives metal: the fine weight is credited to their account. */
  async deposit(dto: DepositMetalDto, user: AuthUser) {
    this.assertBranch(user, dto.branchId); await this.branches.assertAllExist([dto.branchId]); await this.customers.findOne(dto.customerId);
    const purity = lotPurity(dto as any), fineMg = fineMgOf(dto.netMg, purity);
    if (fineMg < 1) throw new BadRequestException('That weight is too small to count');
    return saveOnce(this.conn, 'metal-deposit', dto, async session => {
      const voucherNo = await this.numbering.next(dto.branchId, 'MA', session);
      if (dto.toRawStock !== false) await this.raw.move({ branchId: dto.branchId, metal: dto.metal, type: 'ADJUST', netMg: dto.netMg, fineMg, refType: 'METAL_ACCOUNT', note: `Customer metal deposit ${voucherNo}`, actorId: user.id }, session);
      const a = await this.accounts.findOneAndUpdate({ customerId: oid(dto.customerId) }, { $inc: { [FIELD[dto.metal]]: fineMg }, $setOnInsert: { customerId: oid(dto.customerId) } }, { new: true, upsert: true, session });
      const [e] = await this.ledger.create([{ customerId: a.customerId, branchId: oid(dto.branchId), kind: 'DEPOSIT', metal: dto.metal, purityPct: purity, netMg: dto.netMg, fineMg, balanceAfterFineMg: a[FIELD[dto.metal]], voucherNo, note: dto.note, createdBy: oid(user.id) }], { session });
      return { entry: e, balance: { goldFineMg: a.goldFineMg ?? 0, silverFineMg: a.silverFineMg ?? 0 } };
    });
  }

  /** Customer takes metal back (any purity). The fine weight taken is weight × purity; the balance can never go below zero. */
  async withdraw(dto: WithdrawMetalDto, user: AuthUser) {
    this.assertBranch(user, dto.branchId); await this.branches.assertAllExist([dto.branchId]);
    const purity = lotPurity(dto as any), fineMg = fineMgOf(dto.netMg, purity);
    if (fineMg < 1) throw new BadRequestException('That weight is too small to count');
    return saveOnce(this.conn, 'metal-withdraw', dto, async session => {
      const f = FIELD[dto.metal], a = await this.accounts.findOneAndUpdate({ customerId: oid(dto.customerId), [f]: { $gte: fineMg } }, { $inc: { [f]: -fineMg } }, { new: true, session });
      if (!a) { const cur = await this.accounts.findOne({ customerId: oid(dto.customerId) }).session(session).lean(); throw new BadRequestException(`The account holds ${((cur?.[f] ?? 0) / 1000).toFixed(3)} g fine ${dto.metal.toLowerCase()}; ${(fineMg / 1000).toFixed(3)} g was asked for`); }
      const voucherNo = await this.numbering.next(dto.branchId, 'MA', session);
      if (dto.fromRawStock !== false) await this.raw.move({ branchId: dto.branchId, metal: dto.metal, type: 'ADJUST', netMg: -dto.netMg, fineMg: -fineMg, refType: 'METAL_ACCOUNT', note: `Customer metal withdrawal ${voucherNo}`, actorId: user.id }, session);
      const [e] = await this.ledger.create([{ customerId: a.customerId, branchId: oid(dto.branchId), kind: 'WITHDRAW', metal: dto.metal, purityPct: purity, netMg: dto.netMg, fineMg: -fineMg, balanceAfterFineMg: a[f], voucherNo, note: dto.note, createdBy: oid(user.id) }], { session });
      return { entry: e, balance: { goldFineMg: a.goldFineMg ?? 0, silverFineMg: a.silverFineMg ?? 0 } };
    });
  }

  /** Admin correction (e.g. gold given back after a returned bill). Never below zero. */
  async adjust(dto: AdjustMetalDto, user: AuthUser) {
    if (!dto.fineMg) throw new BadRequestException('Nothing to change');
    return saveOnce(this.conn, 'metal-adjust', dto, async session => {
      const f = FIELD[dto.metal];
      const a = await this.accounts.findOneAndUpdate({ customerId: oid(dto.customerId), ...(dto.fineMg < 0 && { [f]: { $gte: -dto.fineMg } }) }, { $inc: { [f]: dto.fineMg }, $setOnInsert: { customerId: oid(dto.customerId) } }, { new: true, upsert: dto.fineMg > 0, session });
      if (!a) throw new BadRequestException('The account does not hold that much');
      await this.ledger.create([{ customerId: a.customerId, branchId: oid(dto.branchId), kind: 'ADJUST', metal: dto.metal, fineMg: dto.fineMg, balanceAfterFineMg: a[f], note: dto.reason, createdBy: oid(user.id) }], { session });
      return { customerId: dto.customerId, goldFineMg: a.goldFineMg ?? 0, silverFineMg: a.silverFineMg ?? 0 };
    });
  }

  // ---------- on a bill ----------
  /** Draft-time check (no writes): gold from the account, valued at the bill's rate for pure gold. */
  async checkUse(fineMg: number, customerId: string | undefined, rates: Record<string, { ratePerGramPaise: number }>, session?: ClientSession) {
    if (!fineMg) return { fineMg: 0, ratePerFineGramPaise: 0, valuePaise: 0 };
    if (!customerId) throw new BadRequestException('Select the customer before using their metal account');
    const rate = impliedFineRate(rates); if (!rate) throw new BadRequestException('No gold rate is set, so the metal cannot be valued');
    const a = await this.accounts.findOne({ customerId: oid(customerId) }).session(session ?? null).lean();
    if (fineMg > (a?.goldFineMg ?? 0)) throw new BadRequestException(`The customer's account holds only ${((a?.goldFineMg ?? 0) / 1000).toFixed(3)} g fine gold`);
    return { fineMg, ratePerFineGramPaise: rate, valuePaise: metalValue(fineMg, rate) };
  }

  /** Inside the invoice transaction: guarded debit + ledger line linked to the invoice. */
  async redeem(i: { customerId: string; fineMg: number; ratePerFineGramPaise: number; valuePaise: number; invoiceId: string; invoiceNumber: string; branchId: string; actorId: string }, session: ClientSession) {
    const a = await this.accounts.findOneAndUpdate({ customerId: oid(i.customerId), goldFineMg: { $gte: i.fineMg } }, { $inc: { goldFineMg: -i.fineMg } }, { new: true, session });
    if (!a) throw new BadRequestException('The metal in the customer\'s account was already used or is no longer there');
    await this.ledger.create([{ customerId: a.customerId, branchId: oid(i.branchId), kind: 'BILL_USE', metal: 'GOLD', fineMg: -i.fineMg, balanceAfterFineMg: a.goldFineMg, ratePerFineGramPaise: i.ratePerFineGramPaise, valuePaise: i.valuePaise,
      invoiceId: oid(i.invoiceId), invoiceNumber: i.invoiceNumber, createdBy: oid(i.actorId) }], { session });
  }

  async statement(customerId: string, page: number, limit: number) {
    const f = { customerId: oid(customerId) };
    const [items, total] = await Promise.all([this.ledger.find(f).sort({ at: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(), this.ledger.countDocuments(f)]);
    return { items, total, page, limit };
  }

  // ---------- raw metal between branches ----------
  /** Moves raw (old) metal from one branch to another in one step: out of one stock, into the other, with a record. */
  async transferRaw(dto: TransferRawDto, user: AuthUser) {
    if (dto.fromBranchId === dto.toBranchId) throw new BadRequestException('Choose two different branches');
    if (dto.fineMg > dto.netMg) throw new BadRequestException('Fine weight cannot exceed net weight');
    this.assertBranch(user, dto.fromBranchId); await this.branches.assertAllExist([dto.fromBranchId, dto.toBranchId]);
    return saveOnce(this.conn, 'raw-transfer', dto, async session => {
      const transferNo = await this.numbering.next(dto.fromBranchId, 'RT', session);
      const base = { metal: dto.metal, type: 'ADJUST' as const, refType: 'RAW_TRANSFER', note: `${transferNo}${dto.note ? `: ${dto.note}` : ''}`, actorId: user.id };
      await this.raw.move({ ...base, branchId: dto.fromBranchId, netMg: -dto.netMg, fineMg: -dto.fineMg }, session);     // guarded: cannot send more than the branch has
      await this.raw.move({ ...base, branchId: dto.toBranchId, netMg: dto.netMg, fineMg: dto.fineMg }, session);
      const [t] = await this.transfers.create([{ transferNo, fromBranchId: oid(dto.fromBranchId), toBranchId: oid(dto.toBranchId), metal: dto.metal, netMg: dto.netMg, fineMg: dto.fineMg, note: dto.note, createdBy: oid(user.id) }], { session });
      return t;
    });
  }

  async listTransfers(q: RawTransferListQueryDto, user: AuthUser) {
    const f: Record<string, any> = {};
    if (q.branchId) { this.assertBranch(user, q.branchId); f.$or = [{ fromBranchId: oid(q.branchId) }, { toBranchId: oid(q.branchId) }]; }
    else if (user.role !== 'ADMIN') { const ids = user.branchIds.map(oid); f.$or = [{ fromBranchId: { $in: ids } }, { toBranchId: { $in: ids } }]; }
    const [items, total] = await Promise.all([this.transfers.find(f).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(), this.transfers.countDocuments(f)]);
    return { items, total, page: q.page, limit: q.limit };
  }
}
