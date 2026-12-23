import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { appendOnly } from '../../common/utils/append-only';

/** A customer's points balance (an atomic cache of the ledger). */
@Schema({ timestamps: true, versionKey: false })
export class LoyaltyAccount {
  @Prop({ type: Types.ObjectId, required: true, unique: true }) customerId: Types.ObjectId;
  @Prop({ default: 0 }) points: number;
  @Prop({ default: 0 }) lifetimeEarned: number;
}
export const LoyaltyAccountSchema = SchemaFactory.createForClass(LoyaltyAccount);

/** Immutable points statement. points is signed: + earned / given back, − used / taken away. */
@Schema({ timestamps: { createdAt: 'at', updatedAt: false }, versionKey: false })
export class LoyaltyLedger {
  @Prop({ type: Types.ObjectId, required: true, index: true }) customerId: Types.ObjectId;
  @Prop({ required: true, enum: ['EARN', 'REDEEM', 'REVERSE_EARN', 'REVERSE_REDEEM', 'ADJUST'] }) kind: 'EARN' | 'REDEEM' | 'REVERSE_EARN' | 'REVERSE_REDEEM' | 'ADJUST';
  @Prop({ required: true }) points: number;
  @Prop({ required: true }) balanceAfter: number;
  @Prop() valuePaise?: number;                        // REDEEM: the rupee value taken off the bill
  @Prop() basePaise?: number;                         // EARN: the bill value the points were earned on
  @Prop({ type: Types.ObjectId, index: true }) invoiceId?: Types.ObjectId;
  @Prop() invoiceNumber?: string;
  @Prop({ type: Types.ObjectId }) branchId?: Types.ObjectId;
  @Prop() note?: string;
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
  at: Date;
}
export const LoyaltyLedgerSchema = SchemaFactory.createForClass(LoyaltyLedger);
LoyaltyLedgerSchema.index({ customerId: 1, at: -1 });
appendOnly(LoyaltyLedgerSchema, 'LoyaltyLedger');

/** One row of programme rules. */
@Schema({ timestamps: true, versionKey: false })
export class LoyaltyConfig {
  @Prop({ required: true, unique: true, default: 'global' }) key: string;
  @Prop() enabled?: boolean;
  @Prop() earnPointsPer100?: number;       // points earned per ₹100 of the bill's taxable value
  @Prop() redeemPaisePerPoint?: number;    // what one point is worth, in paise
  @Prop() minRedeemPoints?: number;        // least points that can be used on one bill
  @Prop() maxRedeemPct?: number;           // most of a bill (in %) that points may pay for
}
export const LoyaltyConfigSchema = SchemaFactory.createForClass(LoyaltyConfig);
