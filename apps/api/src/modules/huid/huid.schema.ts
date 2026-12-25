import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';

export const HUID_STATUSES = ['IN_STOCK', 'IN_TRANSIT', 'SOLD', 'VOID'] as const;
export type HuidStatus = (typeof HUID_STATUSES)[number];

/**
 * One hallmarked piece: its 6-character BIS HUID, the product it belongs to, and where it is in its life
 * (in stock → sold on an invoice → back in stock if the invoice is credited; or sent to another branch and received there). One HUID exists once, ever.
 */
@Schema({ timestamps: true, versionKey: false })
export class Huid {
  @Prop({ required: true, unique: true, uppercase: true, trim: true }) huid: string;
  @Prop({ type: Types.ObjectId, required: true, index: true }) productId: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true, index: true }) branchId: Types.ObjectId;       // branch that has the piece (moves with a transfer)
  /** IN_TRANSIT = sent to another branch and not received there yet: it cannot be sold meanwhile. */
  @Prop({ required: true, enum: HUID_STATUSES, default: 'IN_STOCK', index: true }) status: HuidStatus;
  @Prop({ type: Types.ObjectId, index: true }) invoiceId?: Types.ObjectId;
  @Prop() invoiceNumber?: string;
  @Prop() soldAt?: Date;
  @Prop() note?: string;
  /** Short history: registered, sent to and received at a branch, sold on …, returned on …, voided. */
  @Prop({ type: [Object], default: [] }) events: { type: string; at: Date; ref?: string; by?: string; note?: string }[];
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
  createdAt: Date;
}
export const HuidSchema = SchemaFactory.createForClass(Huid);
HuidSchema.index({ productId: 1, status: 1 });
