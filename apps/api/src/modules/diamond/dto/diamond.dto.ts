import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsMongoId, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/dto/page-query.dto';
import { CLARITIES, COLOURS, CUTS, LABS, SHAPES } from '../diamond.schema';

export class CreateStoneDto {
  @IsMongoId() branchId: string;
  @IsOptional() @IsIn(['DIAMOND', 'GEMSTONE']) kind?: 'DIAMOND' | 'GEMSTONE';
  @IsOptional() @IsString() @MaxLength(40) gemName?: string;
  @IsIn(SHAPES as unknown as string[]) shape: string;
  @IsInt() @Min(1) @Max(100_000) caratHundredths: number;            // 0.45 ct = 45
  @IsOptional() @IsIn(COLOURS as unknown as string[]) colour?: string;
  @IsOptional() @IsIn(CLARITIES as unknown as string[]) clarity?: string;
  @IsOptional() @IsIn(CUTS as unknown as string[]) cut?: string;
  @IsOptional() @IsIn(LABS as unknown as string[]) lab?: string;
  @IsOptional() @Matches(/^[A-Za-z0-9-]{4,30}$/, { message: 'certNo must be letters/digits' }) certNo?: string;
  @IsInt() @Min(0) costPaise: number;
  @IsInt() @Min(100) pricePaise: number;
  /** Enter several identical stones (same grading and price) in one go; no certificate number then. */
  @IsOptional() @IsInt() @Min(1) @Max(50) copies?: number;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class UpdateStonePriceDto { @IsInt() @Min(100) pricePaise: number }
export class VoidStoneDto { @IsString() @MinLength(3) reason: string }

/** Makes a diamond jewellery piece: the metal part, and which stones go in it. */
export class BuildJewelleryDto {
  @IsMongoId() branchId: string;
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @IsMongoId() categoryId: string;
  @IsOptional() @IsMongoId() subcategoryId?: string;
  @IsIn(['GOLD', 'SILVER']) metal: 'GOLD' | 'SILVER';
  @IsOptional() @IsIn([24, 22, 18]) karat?: 24 | 22 | 18;
  @IsOptional() @Min(1) @Max(100) purityPct?: number;
  @IsInt() @Min(1) grossMg: number;                                  // including the stones
  @IsInt() @Min(1) netMg: number;                                    // the metal
  @IsOptional() @IsIn(['PER_GRAM', 'FLAT', 'PERCENT']) makingType?: 'PER_GRAM' | 'FLAT' | 'PERCENT';
  @IsOptional() @IsInt() @Min(0) makingValue?: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @IsMongoId({ each: true }) stoneIds: string[];
  @IsOptional() @IsString() @MaxLength(40) designNo?: string;
  @IsOptional() @IsBoolean() huidRequired?: boolean;
}
export class DismantleDto { @IsString() @MinLength(3) reason: string }

export class StoneListQueryDto extends PageQueryDto {
  @IsOptional() @IsMongoId() branchId?: string;
  @IsOptional() @IsIn(['IN_STOCK', 'SET', 'SOLD', 'VOID']) status?: string;
  @IsOptional() @IsIn(SHAPES as unknown as string[]) shape?: string;
  @IsOptional() @IsString() q?: string;                              // stone number or certificate number
}
export class DiamondSummaryQueryDto {
  @IsOptional() @IsMongoId() branchId?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
}
export class JewelleryListQueryDto extends PageQueryDto {
  @IsOptional() @IsMongoId() branchId?: string;
  @IsOptional() @IsIn(['ACTIVE', 'DISMANTLED']) status?: string;
}
