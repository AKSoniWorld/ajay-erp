import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';

/**
 * One hallmarked piece: its 6-character BIS HUID, the product it belongs to, and where it is in its life
 * (in stock → sold on an invoice → back in stock if the invoice is credited). One HUID exists once, ever.
 */
@Schema({ timestamps: true, versionKey: false })
export class Huid {
  @Prop({ required: true, unique: true, uppercase: true, trim: true }) huid: string;
  @Prop({ type: Types.ObjectId, required: true, index: true }) productId: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true, index: true }) branchId: Types.ObjectId;       // branch it was registered at
  @Prop({ required: true, enum: ['IN_STOCK', 'SOLD', 'VOID'], default: 'IN_STOCK', index: true }) status: 'IN_STOCK' | 'SOLD' | 'VOID';
  @Prop({ type: Types.ObjectId, index: true }) invoiceId?: Types.ObjectId;
  @Prop() invoiceNumber?: string;
  @Prop() soldAt?: Date;
  @Prop() note?: string;
  /** Short history: registered, sold on …, returned on …, voided. */
  @Prop({ type: [Object], default: [] }) events: { type: string; at: Date; ref?: string; by?: string; note?: string }[];
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
  createdAt: Date;
}
export const HuidSchema = SchemaFactory.createForClass(Huid);
HuidSchema.index({ productId: 1, status: 1 });
