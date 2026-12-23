import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { appendOnly } from '../../common/utils/append-only';
import { PAY_MODES, PayMode } from '@ajay/shared';

export interface PledgedItem { description: string; metal: 'GOLD' | 'SILVER'; karat?: number; purityPct: number; grossMg: number; netMg: number; valuePaise: number; photos?: string[] }

/**
 * A loan against pledged jewellery. The shop lends money; the customer's items are held until the loan is repaid.
 * Interest is simple, charged per month (30-day basis) on the principal outstanding, and posted whenever money moves,
 * so repaying part of the principal changes the interest from that day on.
 */
@Schema({ timestamps: true, versionKey: false })
export class Loan {
  @Prop({ required: true, unique: true }) loanNo: string;
  @Prop({ type: Types.ObjectId, required: true, index: true }) branchId: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true, index: true }) customerId: Types.ObjectId;
  @Prop({ required: true }) principalPaise: number;                    // amount lent
  @Prop({ required: true }) outstandingPaise: number;                  // principal still owed
  @Prop({ required: true }) ratePctPerMonth: number;
  @Prop({ required: true }) startDate: string;                         // YYYY-MM-DD (IST)
  @Prop({ required: true }) maturityDate: string;
  @Prop({ required: true }) accruedUpTo: string;                       // interest is posted up to this date
  @Prop({ default: 0 }) interestDuePaise: number;                      // posted, unpaid interest
  @Prop({ default: 0 }) interestPaidPaise: number;
  @Prop({ default: 0 }) principalPaidPaise: number;
  @Prop({ type: [Object], required: true }) items: PledgedItem[];
  @Prop({ required: true }) totalValuePaise: number;                   // appraised value of everything pledged
  @Prop({ required: true, enum: ['ACTIVE', 'CLOSED', 'DEFAULTED'], default: 'ACTIVE', index: true }) status: 'ACTIVE' | 'CLOSED' | 'DEFAULTED';
  @Prop() closedAt?: Date;
  @Prop() defaultReason?: string;
  @Prop() note?: string;
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
  createdAt: Date;
}
export const LoanSchema = SchemaFactory.createForClass(Loan);

export type LoanTxnKind = 'DISBURSE' | 'INTEREST' | 'PRINCIPAL' | 'RELEASE' | 'DEFAULT';
@Schema({ timestamps: { createdAt: 'at', updatedAt: false }, versionKey: false })
export class LoanTxn {
  @Prop({ type: Types.ObjectId, required: true, index: true }) loanId: Types.ObjectId;
  @Prop({ required: true }) loanNo: string;
  @Prop({ type: Types.ObjectId, required: true, index: true }) branchId: Types.ObjectId;
  @Prop({ type: Types.ObjectId }) customerId?: Types.ObjectId;
  @Prop({ required: true, enum: ['DISBURSE', 'INTEREST', 'PRINCIPAL', 'RELEASE', 'DEFAULT'] }) kind: LoanTxnKind;
  @Prop({ default: 0 }) amountPaise: number;
  @Prop({ enum: PAY_MODES }) mode?: PayMode;
  @Prop() voucherNo?: string;
  @Prop() asOf?: string;                          // the date interest was posted up to for this entry
  @Prop() principalAfterPaise?: number;
  @Prop() interestDueAfterPaise?: number;
  @Prop() note?: string;
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
  at: Date;
}
export const LoanTxnSchema = SchemaFactory.createForClass(LoanTxn);
LoanTxnSchema.index({ loanId: 1, at: 1 });
appendOnly(LoanTxnSchema, 'LoanTxn');
