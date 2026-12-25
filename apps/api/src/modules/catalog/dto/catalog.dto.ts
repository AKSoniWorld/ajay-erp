import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsMongoId, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/dto/page-query.dto';

export class CreateCategoryDto {
  @IsString() @MinLength(2) name: string;
  @IsOptional() @IsInt() order?: number;
}
export class CreateSubcategoryDto extends CreateCategoryDto { @IsMongoId() categoryId: string; }
export class UpdateCategoryDto {
  @IsOptional() @IsString() @MinLength(2) name?: string;
  @IsOptional() @IsInt() order?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

const METALS = ['GOLD', 'SILVER', 'DIAMOND'];
export class CreateProductDto {
  @IsString() @MinLength(2) name: string;
  @IsOptional() @IsString() @MinLength(2) shortName?: string;
  @IsOptional() @Matches(/^[A-Za-z0-9-]{3,24}$/) sku?: string; // auto-generated when omitted
  @IsOptional() @IsBoolean() huidRequired?: boolean;
  @IsMongoId() categoryId: string;
  @IsOptional() @IsMongoId() subcategoryId?: string | null;                     // null takes it off
  @IsOptional() @IsMongoId() supplierId?: string | null;                        // vendor of the pieces; null takes it off
  @IsIn(METALS) metal: 'GOLD' | 'SILVER' | 'DIAMOND';
  @IsOptional() @IsIn([24, 22, 18]) karat?: 24 | 22 | 18;                       // required for GOLD
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) purityPct?: number; // gold: defaults from karat
  @IsInt() @Min(1) grossMg: number;
  @IsOptional() @IsInt() @Min(0) netMg?: number; // defaults to grossMg
  @IsOptional() @IsIn(['PER_GRAM', 'FLAT', 'PERCENT']) makingType: 'PER_GRAM' | 'FLAT' | 'PERCENT';
  @IsOptional() @IsInt() @Min(0) makingValue: number;
  @IsOptional() @IsInt() @Min(0) stoneValuePaise?: number;
  @IsOptional() @Matches(/^\d{4,8}$/) hsn?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
}
/** From the product form. */
export class NewProductDto extends CreateProductDto {
  /** The branch that holds the pieces, how many (1 when left out) and their HUIDs, one per piece. */
  @IsOptional() @IsMongoId() branchId?: string;
  @IsOptional() @IsInt() @Min(0) @Max(10_000) openingQty?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @Matches(/^[A-Za-z0-9]{6}$/, { each: true, message: 'Each HUID must be 6 letters/digits' }) huids?: string[];
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class UpdateProductDto extends PartialType(CreateProductDto) {
  @IsOptional() @IsBoolean() active?: boolean;
}

export class ProductImagesDto {
  @IsArray() @ArrayMaxSize(8) @Matches(/^\/api\/v1\/uploads\/[\w.-]+$/, { each: true, message: 'Unknown photo address' }) images: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(8) @Matches(/^\/api\/v1\/uploads\/[\w.-]+$/, { each: true, message: 'Unknown photo address' }) remove?: string[];
}

export class ProductQueryDto extends PageQueryDto {
  @IsOptional() @IsMongoId() categoryId?: string;
  @IsOptional() @IsMongoId() subcategoryId?: string;
  @IsOptional() @IsIn(METALS) metal?: string;
  @IsOptional() @Type(() => String) @IsIn(['true', 'false']) active?: string;
  @IsOptional() @IsIn(['true']) soldDirectly?: string;   // items that were not in the system and were sold on a bill
  @IsOptional() @IsIn(['true']) noSource?: string;       // of those: only where nobody has entered yet where the piece came from
  @IsOptional() @IsMongoId() supplierId?: string;        // pieces of this vendor
  @IsOptional() @IsMongoId() branchId?: string;   // adds stockQty for this branch to every item
}
