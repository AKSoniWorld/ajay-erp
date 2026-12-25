import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { appendOnly } from '../../common/utils/append-only';

/** A customer's metal account: pure (fine) gold and silver the shop holds for them. Fine weight is what counts, so any purity can come in and any purity can go out. */
@Schema({ timestamps: true, versionKey: false })
export class MetalAccount {
  @Prop({ type: Types.ObjectId, required: true, unique: true }) customerId: Types.ObjectId;
  @Prop({ default: 0 }) goldFineMg: number;
  @Prop({ default: 0 }) silverFineMg: number;
}
export const MetalAccountSchema = SchemaFactory.createForClass(MetalAccount);

export type MetalKind = 'DEPOSIT' | 'WITHDRAW' | 'BILL_USE' | 'ADJUST';
/** Immutable statement of a metal account. fineMg is signed: + metal in, − metal out. */
@Schema({ timestamps: { createdAt: 'at', updatedAt: false }, versionKey: false })
export class MetalLedger {
  @Prop({ type: Types.ObjectId, required: true, index: true }) customerId: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true }) branchId: Types.ObjectId;
  @Prop({ required: true, enum: ['DEPOSIT', 'WITHDRAW', 'BILL_USE', 'ADJUST'] }) kind: MetalKind;
  @Prop({ required: true, enum: ['GOLD', 'SILVER'] }) metal: 'GOLD' | 'SILVER';
  @Prop() purityPct?: number;
  @Prop() netMg?: number;                                  // the weight of metal that physically came in / went out
  @Prop({ required: true }) fineMg: number;
  @Prop({ required: true }) balanceAfterFineMg: number;    // that metal's balance after this entry
  @Prop() ratePerFineGramPaise?: number;                   // BILL_USE: the price of one fine gram the bill used
  @Prop() valuePaise?: number;
  @Prop({ type: Types.ObjectId }) invoiceId?: Types.ObjectId;
  @Prop() invoiceNumber?: string;
  @Prop() voucherNo?: string;
  @Prop() note?: string;
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
  at: Date;
}
export const MetalLedgerSchema = SchemaFactory.createForClass(MetalLedger);
MetalLedgerSchema.index({ customerId: 1, at: -1 });
appendOnly(MetalLedgerSchema, 'MetalLedger');

/** Raw (old) metal sent from one branch to another. */
@Schema({ timestamps: true, versionKey: false })
export class RawTransfer {
  @Prop({ required: true, unique: true }) transferNo: string;
  @Prop({ type: Types.ObjectId, required: true, index: true }) fromBranchId: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true, index: true }) toBranchId: Types.ObjectId;
  @Prop({ required: true, enum: ['GOLD', 'SILVER'] }) metal: 'GOLD' | 'SILVER';
  @Prop({ required: true }) netMg: number;
  @Prop({ required: true }) fineMg: number;
  @Prop() note?: string;
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
  createdAt: Date;
}
export const RawTransferSchema = SchemaFactory.createForClass(RawTransfer);
