import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsMongoId, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { PageQueryDto } from '../../../common/dto/page-query.dto';
import { CreateProductDto } from '../../catalog/dto/catalog.dto';

const MAX_MG = 100_000_000;   // 100 kg

/** The lot itself: used by the Stock page and by a "combined lot" line on a purchase. */
export class BulkLotFieldsDto {
  @IsIn(['GOLD', 'SILVER']) metal: 'GOLD' | 'SILVER';
  @IsOptional() @IsIn([24, 22, 18]) karat?: 24 | 22 | 18;                // gold only
  @IsOptional() @IsNumber() @Min(1) @Max(100) purityPct?: number;        // silver required; gold defaults 24K=100, 22K=91.6, 18K=75
  @IsMongoId() categoryId: string;
  @IsInt() @Min(1) @Max(100_000) pieces: number;
  @IsInt() @Min(1) @Max(MAX_MG) netMg: number;                           // total weight of all pieces
  @IsOptional() @IsInt() @Min(1) @Max(MAX_MG) grossMg?: number;
  @IsOptional() @IsString() @MaxLength(200) description?: string;
}

export class CreateBulkDto extends BulkLotFieldsDto {
  @IsMongoId() branchId: string;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;
}

/** One kind of piece to take out of the lot: an existing product, or a new one created in the same step. */
export class ConvertItemDto {
  @IsOptional() @IsMongoId() productId?: string;
  @IsOptional() @ValidateNested() @Type(() => CreateProductDto) newProduct?: CreateProductDto;
  @IsInt() @Min(1) @Max(100_000) pieces: number;
}
export class ConvertBulkDto {
  /** Identifies this conversion. Sending the same id again changes nothing (no double deduction). */
  @IsString() @MinLength(8) @MaxLength(60) opId: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => ConvertItemDto) items: ConvertItemDto[];
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}

export class CloseBulkDto { @IsString() @MinLength(3) reason: string }
export class VoidBulkDto { @IsString() @MinLength(3) reason: string }
export class UndoConvertDto {
  @IsString() @MinLength(8) opId: string;
  @IsString() @MinLength(3) reason: string;
}
export class AdjustBulkDto {
  @IsInt() @Min(-100_000) @Max(100_000) pieces: number;
  @IsInt() @Min(-MAX_MG) @Max(MAX_MG) netMg: number;
  @IsString() @MinLength(3) reason: string;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}

export class BulkListQueryDto extends PageQueryDto {
  @IsOptional() @IsMongoId() branchId?: string;
  @IsOptional() @IsIn(['GOLD', 'SILVER']) metal?: string;
  @IsOptional() @IsIn(['24', '22', '18']) karat?: string;
  @IsOptional() @IsMongoId() categoryId?: string;
  @IsOptional() @IsIn(['OPEN', 'CONSUMED', 'VOID']) status?: string;
}
