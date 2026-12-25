import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';

/** The owner's invoice template for the whole shop ("GLOBAL") or for one branch. A branch without its own uses the shop-wide one; with neither, the standard invoice. */
@Schema({ timestamps: true, versionKey: false })
export class InvoiceTemplate {
  @Prop({ required: true, unique: true }) scopeKey: string;                       // 'GLOBAL' or the branch id
  @Prop({ type: Types.ObjectId }) branchId?: Types.ObjectId;
  @Prop({ type: Object, required: true }) config: Record<string, unknown>;        // always saved through sanitizeTemplate
  @Prop({ default: 1 }) version: number;
  @Prop({ type: Types.ObjectId }) updatedBy?: Types.ObjectId;
  updatedAt: Date;
}
export const InvoiceTemplateSchema = SchemaFactory.createForClass(InvoiceTemplate);
