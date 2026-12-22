import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';

export const SHAPES = ['ROUND', 'PRINCESS', 'OVAL', 'PEAR', 'MARQUISE', 'EMERALD', 'CUSHION', 'HEART', 'RADIANT', 'OTHER'] as const;
export const CLARITIES = ['FL', 'IF', 'VVS1', 'VVS2', 'VS1', 'VS2', 'SI1', 'SI2', 'I1', 'I2', 'I3'] as const;
export const COLOURS = ['D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N-Z', 'FANCY'] as const;
export const CUTS = ['EX', 'VG', 'G', 'F', 'P'] as const;
export const LABS = ['NONE', 'IGI', 'GIA', 'HRD', 'SGL', 'OTHER'] as const;
export type StoneStatus = 'IN_STOCK' | 'SET' | 'SOLD' | 'VOID';

/** One diamond or coloured stone in stock, with its grading, certificate, cost and selling value. Weight is in hundredths of a carat (0.45 ct = 45). */
@Schema({ timestamps: true, versionKey: false })
export class Diamond {
  @Prop({ required: true, unique: true }) stoneNo: string;
  @Prop({ type: Types.ObjectId, required: true, index: true }) branchId: Types.ObjectId;
  @Prop({ required: true, enum: ['DIAMOND', 'GEMSTONE'], default: 'DIAMOND' }) kind: 'DIAMOND' | 'GEMSTONE';
  @Prop() gemName?: string;                                   // GEMSTONE: ruby, emerald …
  @Prop({ required: true, enum: SHAPES }) shape: string;
  @Prop({ required: true }) caratHundredths: number;
  @Prop({ enum: COLOURS }) colour?: string;
  @Prop({ enum: CLARITIES }) clarity?: string;
  @Prop({ enum: CUTS }) cut?: string;
  @Prop({ enum: LABS, default: 'NONE' }) lab: string;
  @Prop({ sparse: true, unique: true }) certNo?: string;      // one certificate number belongs to one stone
  @Prop({ required: true }) costPaise: number;                // what the shop paid
  @Prop({ required: true }) pricePaise: number;               // what it is sold for (goes into the piece's stone value)
  @Prop({ required: true, enum: ['IN_STOCK', 'SET', 'SOLD', 'VOID'], default: 'IN_STOCK', index: true }) status: StoneStatus;
  @Prop({ type: Types.ObjectId, index: true }) setInProductId?: Types.ObjectId;       // the jewellery piece it is set in
  @Prop({ type: Types.ObjectId }) invoiceId?: Types.ObjectId;
  @Prop() invoiceNumber?: string;
  @Prop() soldAt?: Date;
  @Prop() note?: string;
  @Prop({ type: [Object], default: [] }) events: { type: string; at: Date; ref?: string; by?: string; note?: string }[];
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
  createdAt: Date;
}
export const DiamondSchema = SchemaFactory.createForClass(Diamond);
DiamondSchema.index({ branchId: 1, status: 1 });

/** A diamond jewellery piece: an ordinary product (so stock, tags, billing and HUID all work) plus the stones set in it. One piece = one item. */
@Schema({ timestamps: true, versionKey: false })
export class DiamondJewellery {
  @Prop({ type: Types.ObjectId, required: true, unique: true }) productId: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true, index: true }) branchId: Types.ObjectId;
  @Prop({ type: [Types.ObjectId], required: true }) stoneIds: Types.ObjectId[];
  @Prop({ required: true }) stoneValuePaise: number;          // Σ stone selling values = the product's stone value
  @Prop({ required: true }) stoneCostPaise: number;
  @Prop() designNo?: string;
  @Prop({ required: true, enum: ['ACTIVE', 'DISMANTLED'], default: 'ACTIVE', index: true }) status: 'ACTIVE' | 'DISMANTLED';
  @Prop() dismantleReason?: string;
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;
  createdAt: Date;
}
export const DiamondJewellerySchema = SchemaFactory.createForClass(DiamondJewellery);
