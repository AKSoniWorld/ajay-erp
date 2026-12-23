import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsMongoId, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { PageQueryDto } from '../../../common/dto/page-query.dto';
import { PAY_MODES, PHOTO_URL, PayMode } from '@ajay/shared';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export class PledgedItemDto {
  @IsString() @MinLength(2) @MaxLength(120) description: string;
  @IsIn(['GOLD', 'SILVER']) metal: 'GOLD' | 'SILVER';
  @IsOptional() @IsIn([24, 22, 18]) karat?: 24 | 22 | 18;
  @IsOptional() @IsNumber() @Min(1) @Max(100) purityPct?: number;
  @IsInt() @Min(1) grossMg: number;
  @IsInt() @Min(1) netMg: number;
  @IsInt() @Min(100) valuePaise: number;                      // appraised value of this item
  @IsOptional() @IsArray() @ArrayMaxSize(5) @Matches(PHOTO_URL, { each: true, message: 'Unknown photo address' }) photos?: string[];
}
export class CreateLoanDto {
  @IsMongoId() customerId: string;
  @IsMongoId() branchId: string;
  @IsInt() @Min(100) principalPaise: number;
  @IsNumber() @Min(0) @Max(10) ratePctPerMonth: number;
  @IsOptional() @IsInt() @Min(1) @Max(60) tenureMonths?: number;
  @IsOptional() @Matches(DAY) startDate?: string;
  @IsIn(PAY_MODES as unknown as string[]) mode: PayMode;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => PledgedItemDto) items: PledgedItemDto[];
  @IsOptional() @IsString() @MaxLength(200) note?: string;
  /** Needed when a cash loan is at or above the cash limit. */
  @IsOptional() @IsBoolean() acknowledgeCashLimit?: boolean;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class PayLoanDto {
  @IsInt() @Min(0) interestPaise: number;
  @IsInt() @Min(0) principalPaise: number;
  @IsIn(PAY_MODES as unknown as string[]) mode: PayMode;
  @IsOptional() @Matches(DAY) asOf?: string;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class DefaultLoanDto { @IsString() @MinLength(3) reason: string }
export class LoanQuoteQueryDto { @IsOptional() @Matches(DAY) asOf?: string }
export class LoanListQueryDto extends PageQueryDto {
  @IsOptional() @IsMongoId() branchId?: string;
  @IsOptional() @IsMongoId() customerId?: string;
  @IsOptional() @IsIn(['ACTIVE', 'CLOSED', 'DEFAULTED']) status?: string;
  @IsOptional() @IsIn(['true']) overdue?: string;
}
