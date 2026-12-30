import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { PayMode } from '@ajay/shared';

@Schema({ timestamps: true, minimize: false })
export class Invoice {
  @Prop({ type: Types.ObjectId, required: true, index: true }) branchId: Types.ObjectId;
  @Prop({ enum: ['SALE', 'CREDIT_NOTE'], default: 'SALE' }) type: 'SALE' | 'CREDIT_NOTE';
  @Prop() number?: string;
  @Prop({ enum: ['DRAFT', 'FINAL', 'CANCELLED'], default: 'DRAFT', index: true }) status: 'DRAFT' | 'FINAL' | 'CANCELLED';
  @Prop({ enum: ['GST', 'NON_GST'], default: 'GST', index: true }) taxMode: 'GST' | 'NON_GST'; // tax invoice vs bill of supply
  @Prop({ default: false }) locked: boolean;
  @Prop({ type: Types.ObjectId, index: true }) customerId?: Types.ObjectId;
  /**
   * Priced lines (qty-multiplied paise): productId,name,sku,hsn,metal,purityPct,grossMg,netMg,qty,metalValue,stoneValue,making,
   * photo (address of the picture taken for this bill, or the product's main photo at that time), newItem (what was typed for an item that was not in the system)
   */
  @Prop({ type: [Object], default: [] }) lines: any[];
  /** Rate actually applied per grade, frozen with the bill: { GOLD_22K: { rateId, ratePerGramPaise, source: GLOBAL|BRANCH|MANUAL, baseRatePerGramPaise?, overriddenBy? } } */
  @Prop({ type: Object, default: {} }) rates: Record<string, { rateId: string; ratePerGramPaise: number; source?: 'GLOBAL' | 'BRANCH' | 'MANUAL'; baseRatePerGramPaise?: number; overriddenBy?: string }>;
  /** Draft only: rates typed in by an authorised user for this bill (paise/g by grade). Kept so the draft prices the same when it is finalized. */
  @Prop({ type: Object }) rateOverrides?: Record<string, number>;
  @Prop({ type: Types.ObjectId }) rateOverrideBy?: Types.ObjectId;
  @Prop({ type: Object }) totals: any;               // pricing.engine output (minus internal exchangeDetail)
  @Prop({ type: [Object], default: [] }) payments: { mode: PayMode; amountPaise: number; ref?: string }[];
  @Prop({ type: [Types.ObjectId], default: [] }) exchangeIds: Types.ObjectId[];
  /** INTERNAL: priced old-metal items {metal,grossMg,lessMg,netMg,purityPct,fineMg,ratePerGramPaise,valuePaise,remarks}. Never in customer output. */
  @Prop({ type: [Object], default: [] }) exchanges: any[];
  @Prop({ type: [Object], default: [] }) exchangeEdits: { at: Date; by: string; before: any[] }[]; // draft edit trail
  /** INTERNAL: dairy balance used on this bill [{schemeId, amountPaise}]. Customer copy shows the total amount only. */
  @Prop({ type: [Object], default: [] }) dairy: { schemeId: string; amountPaise: number; confirmForfeitBonus?: boolean }[];
  @Prop({ type: [Types.ObjectId], default: [] }) dairyLedgerIds: Types.ObjectId[];
  /** INTERNAL: gold entitlement used on this bill [{entitlementId, entitlementNo, karat, goldMg, lockedRatePaise, invoiceRatePaise, valuePaise}] — frozen at finalize. */
  @Prop({ type: [Object], default: [] }) gold: { entitlementId: string; entitlementNo: string; karat: number; goldMg: number; lockedRatePaise: number; invoiceRatePaise: number; valuePaise: number }[];
  @Prop({ type: [Types.ObjectId], default: [] }) goldLedgerIds: Types.ObjectId[];
  /** Loyalty points used on this bill {points, valuePaise}, and points this bill earned. */
  @Prop({ type: Object }) loyalty?: { points: number; valuePaise: number };
  @Prop({ default: 0 }) loyaltyEarned: number;
  /** Gold taken from the customer's metal account to pay for this bill: fine weight, the price per fine gram used, and its value. */
  @Prop({ type: Object }) metalAccount?: { metal: 'GOLD'; fineMg: number; ratePerFineGramPaise: number; valuePaise: number };
  @Prop({ default: 0 }) advancePaise: number;   // customer advance applied to this bill
  @Prop({ default: 0 }) duePaise: number;       // left unpaid on this bill (sale on credit)
  @Prop({ type: Types.ObjectId }) dairyLedgerId?: Types.ObjectId;               // Phase 5
  @Prop() remarks?: string;
  @Prop() printPhotos?: boolean;                     // false: this bill is printed without photos
  /** The custom order this bill is for. Its piece is the line with the order's own id. */
  @Prop({ type: Types.ObjectId }) orderId?: Types.ObjectId;
  @Prop() orderNo?: string;
  @Prop() clientUuid?: string;                       // offline idempotency (Phase 10)
  @Prop({ type: Types.ObjectId }) creditNoteOf?: Types.ObjectId;
  /** Credit notes: 1 for the first return of a bill, 2 for the second… Missing on credit notes made before items could be returned one by one. */
  @Prop() returnNo?: number;
  /** Credit notes: how the value of the goods was given back. Money paid out is in `payments` too (negative). */
  @Prop({ type: Object }) settlement?: { refundPaise: number; advancePaise: number; duePaise: number; points: number; pointsValuePaise: number };
  @Prop() reason?: string;
  @Prop() finalizedAt?: Date;
  @Prop({ type: Types.ObjectId }) finalizedBy?: Types.ObjectId;
  @Prop() contentHash?: string;
  @Prop({ type: Types.ObjectId, index: true }) createdBy?: Types.ObjectId;
  /** Sales made offline and synced later: the device's provisional receipt number, which device, and whether stock went negative. */
  @Prop({ default: false }) offline: boolean;
  @Prop() provisionalNo?: string;
  @Prop() deviceId?: string;
  @Prop({ default: false }) negativeStock: boolean;
  /** An offline bill that was held because of its price and then finished at the amount the customer had paid: that amount, what the server priced, who and when. */
  @Prop({ type: Object }) held?: { paidPaise: number; pricedPaise: number; by: string; at: Date };
  createdAt: Date; // BY AKS
  updatedAt: Date; //BY AKS
}
export type InvoiceDocument = HydratedDocument<Invoice>;
export const InvoiceSchema = SchemaFactory.createForClass(Invoice);

InvoiceSchema.index({ branchId: 1, number: 1 }, { unique: true, partialFilterExpression: { number: { $type: 'string' } } });
InvoiceSchema.index({ clientUuid: 1 }, { unique: true, partialFilterExpression: { clientUuid: { $type: 'string' } } });
InvoiceSchema.index({ creditNoteOf: 1, finalizedAt: 1 });
// Two returns of the same bill at the same moment cannot both count from the same stand. (Until December 2026 this was one credit note per bill; PosService drops that index.)
InvoiceSchema.index({ creditNoteOf: 1, returnNo: 1 }, { unique: true, partialFilterExpression: { creditNoteOf: { $type: 'objectId' } } });

// ---- Immutability: a locked invoice can never be changed or deleted through Mongoose ----
InvoiceSchema.post('init', function (doc: any) { doc.$locals.wasLocked = doc.locked; });
InvoiceSchema.pre('save', function () {
  if (!this.isNew && (this as any).$locals.wasLocked) throw new Error('Invoice is locked');
});
// Update filters get "locked != true" appended, so a locked invoice simply never matches.
InvoiceSchema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndReplace', 'replaceOne'] as any,
  function (this: any) { this.setQuery({ $and: [this.getQuery(), { locked: { $ne: true } }] }); });
InvoiceSchema.pre(['deleteOne', 'deleteMany', 'findOneAndDelete'] as any,
  function () { throw new Error('Invoices cannot be deleted'); });
