import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { GROUPS, Group } from '@ajay/shared';

/**
 * VENDOR: bought (the vendor is in `supplierId`; `purchaseId` when the purchase was entered with it).
 * BRANCH: came from another branch. With `transferId` that branch is asked to confirm, and its stock goes down then; without, it is only noted.
 * ORDER: made by a karigar for a custom order; its metal left his account when it was finished. Nothing is left to say about it.
 * BULK: one of the pieces of a combined stock lot; pieces and weight were taken out of the lot.
 */
export interface ItemOrigin {
  kind: 'VENDOR' | 'BRANCH' | 'BULK' | 'ORDER';
  purchaseId?: Types.ObjectId; purchaseNo?: string;
  branchId?: Types.ObjectId; productId?: Types.ObjectId; sku?: string; transferId?: Types.ObjectId; transferNo?: string; state?: 'WAITING' | 'CONFIRMED' | 'REJECTED' | 'NOTED'; note?: string;
  orderId?: Types.ObjectId; orderNo?: string; karigar?: string;
  lotId?: Types.ObjectId; lotNo?: string; opId?: string;
  vendorToo?: boolean;                       // the vendor of the lot or of the other branch's item was taken over
  by?: string; at?: Date;
}

@Schema({ timestamps: true })
export class Product {
  @Prop({ required: true, trim: true, index: true }) name: string;
  @Prop({ required: true, trim: true }) shortName: string; // printed on tags
  @Prop({ required: true, unique: true, uppercase: true, trim: true }) sku: string;
  @Prop({ type: Types.ObjectId, required: true, index: true }) categoryId: Types.ObjectId;
  @Prop({ type: Types.ObjectId, index: true }) subcategoryId?: Types.ObjectId;   // optional
  @Prop({ required: true, enum: ['GOLD', 'SILVER', 'DIAMOND'] }) metal: 'GOLD' | 'SILVER' | 'DIAMOND';
  /** Who it is for. Products from before December 2026 may have none. */
  @Prop({ type: String, enum: GROUPS, index: true }) group?: Group;
  @Prop({ type: Number, enum: [24, 22, 18] }) karat?: number; // GOLD only — selects the 22K / 18K rate
  @Prop({ required: true }) purityPct: number;      // informational (tags/invoice); NOT used in pricing
  @Prop({ required: true }) grossMg: number;        // integer milligrams
  @Prop({ required: true }) netMg: number;          // metal weight (≤ gross)
  /** false: the branch's standard making charge counts instead of the two fields below (see withMaking). */
  @Prop() customMaking?: boolean;
  /** PER_GRAM: paise per gram · FLAT: paise · PERCENT: basis points (1250 = 12.5%) */
  @Prop({ required: true, enum: ['PER_GRAM', 'FLAT', 'PERCENT'], default: 'FLAT' }) makingType: 'PER_GRAM' | 'FLAT' | 'PERCENT';
  @Prop({ required: true, default: 0 }) makingValue: number;
  @Prop({ default: 0 }) stoneValuePaise: number;   // diamonds/stones, added to jewellery value as-is
  @Prop({ default: '7113' }) hsn: string;
  @Prop({ default: false }) huidRequired: boolean;   // hallmarked item: billing needs one HUID per piece
  @Prop({ type: [String], default: [] }) images: string[];
  @Prop({ trim: true }) description?: string;       // shown in the phone app
  @Prop({ required: true }) qrPayload: string;      // "AJ:<SKU>"
  @Prop({ default: true }) active: boolean;
  @Prop() soldDirectly?: boolean;                   // was not in the system: its details were typed on a bill
  /** Who made or supplied it (a supplier of the ERP), so that a quality problem can be taken up with him. Optional. */
  @Prop({ type: Types.ObjectId, index: true }) supplierId?: Types.ObjectId | null;
  /** Only for an item that was typed on a bill: where its pieces came from. Set by ItemSourceService, which also corrects the stock or the account behind it. */
  @Prop({ type: Object }) origin?: ItemOrigin;
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
}
export type ProductDocument = HydratedDocument<Product>;
export const ProductSchema = SchemaFactory.createForClass(Product);
