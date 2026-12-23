import { Type } from 'class-transformer';
import { IsBoolean, IsDate, IsIn, IsInt, IsMongoId, IsOptional, IsString, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';

/** The purchase behind the item, when it is entered together with the vendor. */
export class ItemPurchaseDto {
  @IsInt() @Min(0) unitCostPaise: number;                  // per piece; with settleInFine only the making
  @IsOptional() @IsBoolean() settleInFine?: boolean;       // the metal is owed in fine weight
  @IsOptional() @IsString() @MaxLength(60) billNo?: string;
  @Type(() => Date) @IsDate() billDate: Date;
}
/** Where the pieces of an item that was typed on a bill came from. NONE takes an earlier answer off. */
export class ItemSourceDto {
  @IsIn(['VENDOR', 'BRANCH', 'BULK', 'NONE']) kind: 'VENDOR' | 'BRANCH' | 'BULK' | 'NONE';
  @ValidateIf(o => o.kind === 'VENDOR') @IsMongoId() supplierId?: string;
  @IsOptional() @ValidateNested() @Type(() => ItemPurchaseDto) purchase?: ItemPurchaseDto;
  @ValidateIf(o => o.kind === 'BRANCH') @IsMongoId() fromBranchId?: string;
  @IsOptional() @IsMongoId() productId?: string;           // BRANCH: the same piece as the other branch has it in stock
  @ValidateIf(o => o.kind === 'BULK') @IsMongoId() lotId?: string;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
