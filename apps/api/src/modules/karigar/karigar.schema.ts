import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { appendOnly } from '../../common/utils/append-only';
import { PAY_MODES, PayMode } from '@ajay/shared';

/** A karigar (goldsmith / craftsman). Balances are an atomic cache of the ledger. */
@Schema({ timestamps: true, versionKey: false })
export class Karigar {
  @Prop({ required: true, trim: true, index: true }) name: string;
  @Prop({ trim: true }) mobile?: string;
  @Prop() address?: string;
  @Prop() note?: string;
  @Prop({ default: true }) active: boolean;
  /** Metal the karigar holds that belongs to us, as fine weight (+ = they hold ours, − = they used their own and we owe them). */
  @Prop({ default: 0 }) fineGoldMg: number;
  @Prop({ default: 0 }) fineSilverMg: number;
  /** Labour we owe the karigar (+) or have paid in advance (−). */
  @Prop({ default: 0 }) cashPaise: number;
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
}
export const KarigarSchema = SchemaFactory.createForClass(Karigar);

const side = { type: Object, default: () => ({ issuedFineMg: 0, receivedFineMg: 0, returnedFineMg: 0 }) };
/** One piece of work given to a karigar: metal goes out, finished goods and leftover metal come back. */
@Schema({ timestamps: true, versionKey: false })
export class KarigarJob {
  @Prop({ required: true, unique: true }) jobNo: string;
  @Prop({ type: Types.ObjectId, required: true, index: true }) karigarId: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true, index: true }) branchId: Types.ObjectId;
  @Prop({ required: true }) description: string;
  @Prop() dueDate?: string;                                     // YYYY-MM-DD
  @Prop({ required: true, enum: ['OPEN', 'CLOSED'], default: 'OPEN', index: true }) status: 'OPEN' | 'CLOSED';
  /** Fine weights per metal: given, received back as finished goods, returned unused. */
  @Prop(side) GOLD: { issuedFineMg: number; receivedFineMg: number; returnedFineMg: number };
  @Prop(side) SILVER: { issuedFineMg: number; receivedFineMg: number; returnedFineMg: number };
  @Prop({ default: 0 }) labourPaise: number;
  @Prop({ type: Object }) wastage?: { GOLD: number; SILVER: number };     // fine mg lost, fixed when the job is closed
  @Prop() closedAt?: Date;
  /** The custom order this work is for. Its finished piece goes to that customer and not into stock. Taken off when the order is cancelled. */
  @Prop({ type: Types.ObjectId, index: true }) orderId?: Types.ObjectId;
  @Prop() orderNo?: string;
  /** The piece of that order is in the shop. Not while he still makes it, and not any more when it went back to him for a change. */
  @Prop() pieceBack?: boolean;
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
  createdAt: Date;
}
export const KarigarJobSchema = SchemaFactory.createForClass(KarigarJob);

export type KarigarKind = 'ISSUE' | 'RECEIPT' | 'RETURN' | 'PAYMENT';
@Schema({ timestamps: { createdAt: 'at', updatedAt: false }, versionKey: false })
export class KarigarLedger {
  @Prop({ type: Types.ObjectId, required: true, index: true }) karigarId: Types.ObjectId;
  @Prop({ type: Types.ObjectId, index: true }) jobId?: Types.ObjectId;
  @Prop() jobNo?: string;
  @Prop({ type: Types.ObjectId, required: true, index: true }) branchId: Types.ObjectId;
  @Prop({ required: true, enum: ['ISSUE', 'RECEIPT', 'RETURN', 'PAYMENT'] }) kind: KarigarKind;
  @Prop({ enum: ['GOLD', 'SILVER'] }) metal?: 'GOLD' | 'SILVER';
  @Prop() purityPct?: number;
  @Prop() netMg?: number;                    // weight of the metal / finished goods in this entry (positive)
  @Prop({ default: 0 }) fineMg: number;      // effect on what the karigar holds: ISSUE +, RECEIPT −, RETURN −
  @Prop({ default: 0 }) cashPaise: number;   // effect on labour owed: RECEIPT + (labour), PAYMENT −
  @Prop({ enum: PAY_MODES }) mode?: PayMode;
  @Prop() voucherNo?: string;
  @Prop() lotNo?: string;                    // RECEIPT: combined stock created from the finished goods
  @Prop() note?: string;
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
  at: Date;
}
export const KarigarLedgerSchema = SchemaFactory.createForClass(KarigarLedger);
KarigarLedgerSchema.index({ karigarId: 1, at: -1 });
appendOnly(KarigarLedgerSchema, 'KarigarLedger');

/**
 * KARIGAR STOCK: the metal that is with a karigar, by branch, metal and purity. It is its own stock — never mixed into shop stock or raw metal.
 * Metal issued adds to it; finished goods received and unused metal returned take from it. It is an atomic cache of the KarigarLedger
 * (rebuildable from it), and the fine weights always add up to the karigar's balance.
 */
@Schema({ timestamps: true, versionKey: false })
export class KarigarStock {
  @Prop({ type: Types.ObjectId, required: true }) karigarId: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true, index: true }) branchId: Types.ObjectId;
  @Prop({ required: true, enum: ['GOLD', 'SILVER'] }) metal: 'GOLD' | 'SILVER';
  @Prop({ required: true }) purityPct: number;
  @Prop({ default: 0 }) netMg: number;       // weight held at this purity (can show a minus when goods came back in a purity other than the one issued)
  @Prop({ default: 0 }) fineMg: number;      // the pure metal held — the figure that counts
}
export const KarigarStockSchema = SchemaFactory.createForClass(KarigarStock);
KarigarStockSchema.index({ karigarId: 1, branchId: 1, metal: 1, purityPct: 1 }, { unique: true });
