import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { ORDER_STATUSES, OrderItem, OrderStatus, PAY_MODES, PayMode } from '@ajay/shared';

/** The finished piece: its real weight, and what came with it. `fromKarigar`: it was taken over from the karigar's account. */
export interface OrderDone { netMg: number; grossMg: number; photo?: string; note?: string; fromKarigar: boolean; labourPaise?: number; at: Date }

/** Jewellery made for one customer (packages/shared/src/order.ts explains the statuses). Money, metal and stock are never kept here: they are in the customer's account, the karigar's job and the bill. */
@Schema({ timestamps: true, versionKey: false, collection: 'custom_orders' })
export class CustomOrder {
  @Prop({ required: true, unique: true }) orderNo: string;
  @Prop({ type: Types.ObjectId, required: true }) branchId: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true, index: true }) customerId: Types.ObjectId;
  @Prop({ type: Object, required: true }) item: OrderItem;
  @Prop() estimatePaise?: number;                               // what the customer was told it will cost
  @Prop({ required: true }) deliveryDate: string;               // YYYY-MM-DD
  @Prop() remark?: string;
  @Prop({ type: [String], default: [] }) designs: string[];     // sample design photos
  @Prop({ required: true, enum: ORDER_STATUSES, default: 'NEW' }) status: OrderStatus;
  /** Every advance taken for this order. The money itself is in the customer's advance account. */
  @Prop({ type: [{ _id: false, receiptNo: String, amountPaise: Number, mode: { type: String, enum: PAY_MODES }, at: Date }], default: [] }) advances: { receiptNo: string; amountPaise: number; mode: PayMode; at: Date }[];
  @Prop({ type: Types.ObjectId }) jobId?: Types.ObjectId;
  @Prop() jobNo?: string;
  @Prop({ type: Types.ObjectId }) karigarId?: Types.ObjectId;
  @Prop() karigar?: string;                                     // his name
  @Prop({ type: Object }) done?: OrderDone;
  @Prop({ type: Types.ObjectId }) invoiceId?: Types.ObjectId;
  @Prop() invoiceNumber?: string;
  @Prop() cancelReason?: string;
  @Prop() lotNo?: string;                                       // cancelled after it was finished: the combined stock the piece went into
  @Prop({ type: [Object], default: [] }) history: { at: Date; by: string; name: string; text: string }[];
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}
export const CustomOrderSchema = SchemaFactory.createForClass(CustomOrder);
CustomOrderSchema.index({ branchId: 1, status: 1, deliveryDate: 1 });
