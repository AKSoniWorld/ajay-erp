import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { appendOnly } from '../../common/utils/append-only';

/**
 * A combined stock lot: several pieces entered together by metal, purity, category, piece count and TOTAL weight
 * (e.g. 3 pieces of a 22K chain, 11 g). It is NOT sellable stock. As individual products are created from it, their
 * pieces and weight are taken out of the lot (see BulkService.convert) and put into normal branch stock.
 * The remaining* fields are an atomic cache of the BulkMovement ledger.
 */
@Schema({ timestamps: true, versionKey: false })
export class BulkStock {
  @Prop({ required: true, unique: true }) lotNo: string;
  @Prop({ type: Types.ObjectId, required: true, index: true }) branchId: Types.ObjectId;
  @Prop({ required: true, enum: ['GOLD', 'SILVER'] }) metal: 'GOLD' | 'SILVER';
  @Prop({ type: Number, enum: [24, 22, 18] }) karat?: 24 | 22 | 18;                    // gold only
  @Prop({ required: true }) purityPct: number;
  @Prop({ type: Types.ObjectId, required: true, index: true }) categoryId: Types.ObjectId;
  @Prop() description?: string;

  // ---- what was entered (never changes) ----
  @Prop({ required: true }) pieces: number;
  @Prop({ required: true }) netMg: number;                    // total metal weight — the weight that is tracked
  @Prop() grossMg?: number;                                   // optional; when given it is tracked too

  // ---- what is left (guarded atomic updates only) ----
  @Prop({ required: true }) remainingPieces: number;
  @Prop({ required: true }) remainingNetMg: number;
  @Prop() remainingGrossMg?: number;

  @Prop({ required: true, enum: ['OPEN', 'CONSUMED', 'VOID'], default: 'OPEN', index: true }) status: 'OPEN' | 'CONSUMED' | 'VOID';
  @Prop({ type: Object, required: true }) source: { kind: 'MANUAL' | 'PURCHASE' | 'KARIGAR'; purchaseId?: string; supplierId?: string; karigarId?: string; jobId?: string };
  @Prop() note?: string;
  @Prop({ unique: true, sparse: true }) requestId?: string;   // double-click / retry guard
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
  createdAt: Date;
}
export const BulkStockSchema = SchemaFactory.createForClass(BulkStock);
BulkStockSchema.index({ branchId: 1, status: 1, createdAt: -1 });

export type BulkMoveType = 'OPENING' | 'CONVERT' | 'UNDO_CONVERT' | 'ADJUST' | 'VARIANCE' | 'VOID';

/** Immutable history of a lot: how it was opened and every piece/weight that left it (linked to the product and stock movement it became). */
@Schema({ timestamps: { createdAt: 'at', updatedAt: false }, versionKey: false })
export class BulkMovement {
  @Prop({ type: Types.ObjectId, required: true, index: true }) lotId: Types.ObjectId;
  @Prop({ required: true }) lotNo: string;
  @Prop({ type: Types.ObjectId, required: true, index: true }) branchId: Types.ObjectId;
  @Prop({ required: true, enum: ['OPENING', 'CONVERT', 'UNDO_CONVERT', 'ADJUST', 'VARIANCE', 'VOID'] }) type: BulkMoveType;
  @Prop({ required: true }) pieces: number;                   // signed: + into the lot, − out of it
  @Prop({ required: true }) netMg: number;                    // signed
  @Prop() grossMg?: number;                                   // signed, only when the lot tracks gross
  @Prop({ required: true }) remainingPieces: number;          // lot balance after this entry
  @Prop({ required: true }) remainingNetMg: number;
  @Prop({ type: Types.ObjectId, index: true }) productId?: Types.ObjectId;   // CONVERT: the individual product this became
  @Prop() sku?: string;
  @Prop() productName?: string;
  @Prop({ type: Types.ObjectId }) stockMovementId?: Types.ObjectId;          // the BranchStock movement it created
  @Prop() opId?: string;                                      // one conversion request; replaying it changes nothing
  @Prop() itemNo?: number;                                    // position of the item inside that request
  @Prop({ type: Types.ObjectId }) undoOf?: Types.ObjectId;    // UNDO_CONVERT: the CONVERT entry it reverses (once only)
  @Prop() note?: string;
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
  at: Date;
}
export const BulkMovementSchema = SchemaFactory.createForClass(BulkMovement);
BulkMovementSchema.index({ lotId: 1, at: 1 });
BulkMovementSchema.index({ lotId: 1, opId: 1, itemNo: 1 }, { unique: true, partialFilterExpression: { opId: { $type: 'string' }, type: 'CONVERT' } });
BulkMovementSchema.index({ undoOf: 1 }, { unique: true, partialFilterExpression: { undoOf: { $exists: true } } });
appendOnly(BulkMovementSchema, 'BulkMovement');
