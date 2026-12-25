import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { appendOnly } from '../../common/utils/append-only';
import { PAY_MODES, PayMode } from '@ajay/shared';

export type GoldType = 'DAIRY_CONVERSION' | 'LOCKED_ADVANCE';

/**
 * One gold entitlement "lot": money turned into a fixed weight of gold at a locked rate.
 * Every lot keeps its own locked rate, so a customer can hold several lots bought at different rates.
 * remainingMg is an atomic cache of the GoldLedger (remaining = Σ CREDIT − Σ DEBIT for the lot).
 */
@Schema({ timestamps: true, versionKey: false })
export class GoldEntitlement {
  @Prop({ required: true, unique: true }) entitlementNo: string;
  @Prop({ required: true, enum: ['DAIRY_CONVERSION', 'LOCKED_ADVANCE'] }) type: GoldType;
  @Prop({ type: Types.ObjectId, required: true, index: true }) customerId: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true, index: true }) branchId: Types.ObjectId;       // branch that issued it (its rate was used)
  @Prop({ type: Number, required: true, enum: [22, 18] }) karat: 22 | 18;

  // ---- permanent snapshot of the moment of conversion: never recalculated ----
  @Prop({ required: true }) ratePerGramPaise: number;
  @Prop() rateId?: string;
  @Prop({ enum: ['GLOBAL', 'BRANCH'] }) rateSource?: 'GLOBAL' | 'BRANCH';
  @Prop({ required: true }) amountPaise: number;          // money that was converted / locked
  @Prop({ required: true }) goldMg: number;               // gold credited (milligrams of this karat)
  @Prop({ default: 0 }) residuePaise: number;             // < 1 mg of money that could not be converted; kept as ordinary advance

  @Prop({ default: 0 }) redeemedMg: number;
  @Prop({ required: true }) remainingMg: number;
  @Prop({ required: true, enum: ['ACTIVE', 'EXHAUSTED', 'REVERSED'], default: 'ACTIVE', index: true }) status: 'ACTIVE' | 'EXHAUSTED' | 'REVERSED';

  /** Where the money came from. */
  @Prop({ type: Object, required: true }) source: {
    kind: 'DAIRY' | 'PAYMENT' | 'ADVANCE_BALANCE';
    schemeId?: string; schemeNo?: string; forfeitedBonus?: boolean;   // DAIRY
    mode?: PayMode; ref?: string;                      // PAYMENT
  };
  @Prop() note?: string;
  @Prop({ unique: true, sparse: true }) requestId?: string;           // double-click / retry guard
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
  @Prop() reversedAt?: Date;
  @Prop({ type: Types.ObjectId }) reversedBy?: Types.ObjectId;
  @Prop() reverseReason?: string;
  @Prop({ enum: PAY_MODES }) refundMode?: PayMode;          // how the money was handed back on reversal
  createdAt: Date;
}
export const GoldEntitlementSchema = SchemaFactory.createForClass(GoldEntitlement);
GoldEntitlementSchema.index({ customerId: 1, status: 1, createdAt: 1 });

/** Immutable gold statement. Credits create a lot, debits use or take it back. */
@Schema({ timestamps: { createdAt: 'at', updatedAt: false }, versionKey: false })
export class GoldLedger {
  @Prop({ type: Types.ObjectId, required: true, index: true }) entitlementId: Types.ObjectId;
  @Prop({ required: true }) entitlementNo: string;
  @Prop({ type: Types.ObjectId, required: true, index: true }) customerId: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true, index: true }) branchId: Types.ObjectId;        // branch where THIS entry happened
  @Prop({ type: Number, required: true }) karat: number;
  @Prop({ required: true, enum: ['CREDIT', 'DEBIT'] }) direction: 'CREDIT' | 'DEBIT';
  @Prop({ required: true, enum: ['DAIRY_CONVERSION', 'LOCKED_ADVANCE', 'INVOICE', 'REVERSAL', 'MANUAL'] }) kind: 'DAIRY_CONVERSION' | 'LOCKED_ADVANCE' | 'INVOICE' | 'REVERSAL' | 'MANUAL';
  @Prop({ required: true }) goldMg: number;                // always positive
  @Prop({ required: true }) balanceAfterMg: number;        // lot's remaining after this entry
  @Prop({ required: true }) lockedRatePaise: number;       // the lot's locked rate
  @Prop({ required: true }) valuePaise: number;            // goldMg at the locked rate
  @Prop() invoiceRatePaise?: number;                       // INVOICE only: rate the bill used for this gold
  @Prop() invoiceValuePaise?: number;                      // INVOICE only: value credited against the bill
  @Prop({ type: Types.ObjectId }) invoiceId?: Types.ObjectId;
  @Prop() invoiceNumber?: string;
  @Prop({ type: Types.ObjectId }) dairyLedgerId?: Types.ObjectId;
  @Prop() note?: string;
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
  at: Date;
}
export const GoldLedgerSchema = SchemaFactory.createForClass(GoldLedger);
GoldLedgerSchema.index({ customerId: 1, at: -1 });
appendOnly(GoldLedgerSchema, 'GoldLedger');
