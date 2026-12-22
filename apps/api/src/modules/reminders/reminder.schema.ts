import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';

/** A reminder somebody wrote by hand ("call about the necklace order"). The automatic ones (birthdays, dues, loans …) are worked out from the data and never stored. */
@Schema({ timestamps: true, versionKey: false })
export class Reminder {
  @Prop({ type: Types.ObjectId, index: true }) branchId?: Types.ObjectId;
  @Prop({ type: Types.ObjectId }) customerId?: Types.ObjectId;
  @Prop({ required: true }) title: string;
  @Prop() note?: string;
  @Prop({ required: true, index: true }) dueDate: string;                // YYYY-MM-DD
  @Prop({ required: true, enum: ['OPEN', 'DONE'], default: 'OPEN', index: true }) status: 'OPEN' | 'DONE';
  @Prop() doneAt?: Date;
  @Prop({ type: Types.ObjectId }) doneBy?: Types.ObjectId;
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
}
export const ReminderSchema = SchemaFactory.createForClass(Reminder);
