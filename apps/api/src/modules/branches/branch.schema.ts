import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { PAPERS, Paper, StandardMaking } from '@ajay/shared';

@Schema({ timestamps: true })
export class Branch {
  @Prop({ required: true, unique: true, uppercase: true, trim: true }) code: string;
  @Prop({ required: true, trim: true }) name: string;
  @Prop() address?: string;
  @Prop() gstin?: string;
  @Prop({ default: 'Jharkhand' }) state: string;
  @Prop({ required: true, unique: true, uppercase: true, trim: true }) invoicePrefix: string;
  @Prop({ default: 0 }) invoiceSeq: number;
  @Prop() whatsappNumber?: string;
  @Prop({ type: Object, default: { tagSize: '40x25', connection: 'usb' } })
  printer: { tagSize: '40x25' | '50x25'; connection: 'usb' | 'bluetooth' | 'agent'; deviceName?: string; language?: 'ESCPOS' | 'TSPL' };
  @Prop({ enum: ['AMOUNT', 'AMOUNT_AND_FINE_WEIGHT'], default: 'AMOUNT' }) exchangeDisplay: 'AMOUNT' | 'AMOUNT_AND_FINE_WEIGHT';
  @Prop({ enum: PAPERS, default: 'A4' }) invoicePaper: Paper;     // default paper for bills / invoices / credit notes (A5 = half of A4, 80MM = thermal roll)
  @Prop({ enum: PAPERS, default: 'A5' }) receiptPaper: Paper;     // default paper for advance, due and dairy receipts
  /** true → issues GST tax invoices only · false (unregistered) → issues bills of supply (no GST) only. Admin-set, audited. */
  @Prop({ default: true }) gstRegistered: boolean;
  /** The most sales staff may take off a bill here: a share of the bill (%), an amount, or both (the lower counts). Not set = no limit. Set by the admin or this branch's owner. */
  @Prop({ type: Object }) staffDiscount?: { maxPct?: number | null; maxPaise?: number | null; setBy?: string; setAt?: Date };
  /** The making charge of all items without one of their own, per metal. Set by the admin (also for all branches at once) or this branch's owner. */
  @Prop({ type: Object }) standardMaking?: StandardMaking & { setBy?: string; setAt?: Date };
  /** The branch's own UPI ID. Bills show a QR with this ID and the exact amount. Set by the admin or this branch's owner, never by sales staff. */
  @Prop({ type: Object }) upi?: { id: string; name?: string; setBy?: string; setAt?: Date } | null;
  @Prop({ default: true }) active: boolean;
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
}
export type BranchDocument = HydratedDocument<Branch>;
export const BranchSchema = SchemaFactory.createForClass(Branch);
