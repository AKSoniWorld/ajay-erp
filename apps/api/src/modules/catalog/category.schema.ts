import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';

/** One collection for both levels: parentId = null → Category, otherwise → Subcategory. */
@Schema({ timestamps: true })
export class Category {
  @Prop({ required: true, trim: true }) name: string;
  @Prop({ type: Types.ObjectId, default: null }) parentId: Types.ObjectId | null;
  @Prop({ default: 0 }) order: number;
  @Prop({ default: true }) active: boolean;
  /** Three letters for the product codes (RNG in SIL-LAD-RNG-0001). Main categories only; fixed once a product has it. */
  @Prop() code?: string;
  /** Where it is offered: metal and group, such as SILVER-LADIES. A subcategory without any is offered wherever its category is. */
  @Prop({ type: [String], default: [] }) places: string[];
  /** Its pictures, one for each place that has its own, or under ALL. Without one, the phone shows the newest item's photo. */
  @Prop({ type: Object }) pictures?: Record<string, string>;
}
export const CategorySchema = SchemaFactory.createForClass(Category);
CategorySchema.index({ parentId: 1, name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
CategorySchema.index({ code: 1 }, { unique: true, partialFilterExpression: { code: { $type: 'string' } } });
