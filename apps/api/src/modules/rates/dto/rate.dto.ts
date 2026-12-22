import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsMongoId, IsOptional, IsString, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/dto/page-query.dto';

/** Head-office (admin) rate: applies to every branch that has no override of its own. */
export class SetRateDto {
  @IsIn(['GOLD', 'SILVER']) metal: 'GOLD' | 'SILVER';
  @IsOptional() @IsIn([24, 22, 18]) karat?: 24 | 22 | 18;           // required for GOLD, ignored for SILVER
  @IsIn(['SALE', 'EXCHANGE', 'MARKET']) kind: 'SALE' | 'EXCHANGE' | 'MARKET';
  @IsInt() @Min(1) ratePerGramPaise: number;
  @IsString() @MinLength(3) reason: string;
  @IsOptional() @IsBoolean() confirmLargeChange?: boolean;
}

/** A branch owner's own selling rate for one grade. Only SALE rates can be overridden per branch. */
export class SetBranchRateDto {
  @IsIn(['GOLD', 'SILVER']) metal: 'GOLD' | 'SILVER';
  @IsOptional() @IsIn([24, 22, 18]) karat?: 24 | 22 | 18;
  @IsInt() @Min(1) ratePerGramPaise: number;
  @IsString() @MinLength(3) reason: string;
  @IsOptional() @IsBoolean() confirmLargeChange?: boolean;
}

/** Drop a branch override: the branch goes back to the head-office rate. */
export class ClearBranchRateDto {
  @IsIn(['GOLD', 'SILVER']) metal: 'GOLD' | 'SILVER';
  @IsOptional() @IsIn([24, 22, 18]) karat?: 24 | 22 | 18;
  @IsOptional() @IsString() reason?: string;
}

export class CurrentRatesQueryDto {
  @IsOptional() @IsMongoId() branchId?: string;      // omitted = head-office rates
}

export class RateHistoryQueryDto extends PageQueryDto {
  @IsOptional() @IsIn(['GOLD', 'SILVER']) metal?: string;
  @IsOptional() @Type(() => Number) @IsIn([24, 22, 18]) karat?: number;
  @IsOptional() @IsIn(['SALE', 'EXCHANGE', 'MARKET']) kind?: string;
  /** With a branch: head-office history plus that branch's own changes. Without: head-office history only. */
  @IsOptional() @IsMongoId() branchId?: string;
}
