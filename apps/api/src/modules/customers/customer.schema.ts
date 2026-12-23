import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';

@Schema({ timestamps: true })
export class Customer {
  @Prop({ required: true, trim: true, index: true }) name: string;
  @Prop({ required: true, unique: true }) mobile: string;
  @Prop() address?: string;
  @Prop() remarks?: string;
  /** Optional PAN. Printed on the customer's own bills; never sent to the phones' offline copy and hidden in the audit trail. */
  @Prop() pan?: string;
  /** Optional GSTIN of a customer who buys for a business. Printed on his GST bills. */
  @Prop() gstin?: string;
  /** Birthday / anniversary as YYYY-MM-DD (the year may be a placeholder; only month and day are used for greetings). */
  @Prop() dob?: string;
  @Prop() anniversary?: string;
  /** true = never send this customer an SMS (greetings, reminders or manual). */
  @Prop({ default: false }) smsOptOut?: boolean;
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
}
export const CustomerSchema = SchemaFactory.createForClass(Customer);
