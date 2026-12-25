import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';

export const CASH_ENTRY_KINDS = ['EXPENSE', 'OTHER_IN', 'OTHER_OUT'] as const;
export type CashEntryKind = (typeof CASH_ENTRY_KINDS)[number];

/** Money movements that have no bill behind them: shop expenses, owner putting cash in, cash taken out, bank deposits. */
@Schema({ timestamps: true, versionKey: false })
export class CashEntry {
  @Prop({ required: true, unique: true }) voucherNo: string;
  @Prop({ type: Types.ObjectId, required: true, index: true }) branchId: Types.ObjectId;
  @Prop({ required: true, index: true }) day: string;                    // YYYY-MM-DD (IST) the entry belongs to
  @Prop({ required: true, enum: CASH_ENTRY_KINDS }) kind: CashEntryKind;
  @Prop({ required: true, enum: ['CASH', 'UPI', 'CARD', 'BANK'] }) mode: 'CASH' | 'UPI' | 'CARD' | 'BANK';
  @Prop({ required: true }) amountPaise: number;                          // always positive; kind decides the direction
  @Prop() category?: string;
  @Prop() narration?: string;
  @Prop({ enum: ['ACTIVE', 'VOID'], default: 'ACTIVE' }) status: 'ACTIVE' | 'VOID';
  @Prop() voidReason?: string;
  @Prop({ type: Types.ObjectId }) voidedBy?: Types.ObjectId;
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
  createdAt: Date;
}
export const CashEntrySchema = SchemaFactory.createForClass(CashEntry);

/** Cash in hand at the START of `date` for a branch: the starting point the daily cash report counts from. */
@Schema({ timestamps: true, versionKey: false })
export class CashOpening {
  @Prop({ type: Types.ObjectId, required: true, unique: true }) branchId: Types.ObjectId;
  @Prop({ required: true }) date: string;
  @Prop({ required: true }) amountPaise: number;
  @Prop({ type: Types.ObjectId }) setBy?: Types.ObjectId;
}
export const CashOpeningSchema = SchemaFactory.createForClass(CashOpening);

/** End-of-day count: what the system expected in the drawer, what was counted, and the difference. */
@Schema({ timestamps: true, versionKey: false })
export class CashClose {
  @Prop({ type: Types.ObjectId, required: true }) branchId: Types.ObjectId;
  @Prop({ required: true }) day: string;
  @Prop({ required: true }) expectedPaise: number;
  @Prop({ required: true }) countedPaise: number;
  @Prop({ required: true }) variancePaise: number;                        // counted − expected
  @Prop() note?: string;
  @Prop({ type: Types.ObjectId }) closedBy?: Types.ObjectId;
}
export const CashCloseSchema = SchemaFactory.createForClass(CashClose);
CashCloseSchema.index({ branchId: 1, day: 1 }, { unique: true });
