import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, Matches, IsMongoId, IsOptional, IsString, MinLength, ValidateIf, MaxLength } from 'class-validator';
import { PageQueryDto } from '../../../common/dto/page-query.dto';
import { MOVEMENT_TYPES, MovementType } from '../stock.schema';

export class AdjustDto {
  @IsMongoId() productId: string;
  @IsMongoId() branchId: string;
  @Type(() => Number) @IsInt() qty: number;
  @IsOptional() @IsIn(['OPENING', 'ADJUST']) type: 'OPENING' | 'ADJUST' = 'ADJUST';
  @ValidateIf(o => o.type !== 'OPENING') @IsString() @MinLength(3, { message: 'a reason (note) is required for adjustments' })
  note?: string;
  /** HUIDs of the pieces that are added, one per piece. */
  @IsOptional() @IsArray() @ArrayMaxSize(100) @Matches(/^[A-Za-z0-9]{6}$/, { each: true, message: 'Each HUID must be 6 letters/digits' }) huids?: string[];
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class InventoryQueryDto extends PageQueryDto { @IsOptional() @IsMongoId() branchId?: string; }
export class MovementQueryDto extends InventoryQueryDto {
  @IsOptional() @IsMongoId() productId?: string;
  @IsOptional() @IsIn(MOVEMENT_TYPES as unknown as string[]) type?: MovementType;
}
