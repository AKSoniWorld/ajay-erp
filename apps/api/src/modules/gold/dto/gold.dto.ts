import { IsBoolean, IsIn, IsInt, IsMongoId, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/dto/page-query.dto';
import { PAY_MODES, PayMode } from '@ajay/shared';

/** What the owner saw on screen; the server refuses if the rate moved in the meantime. */
class RateLockBase {
  @IsIn([22, 18]) karat: 22 | 18;
  @IsInt() @Min(1) expectedRatePaise: number;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same transaction
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}

/** Dairy "rate cut": turn (part of) a scheme's balance into gold. amountPaise omitted = the whole balance. */
export class DairyConversionDto extends RateLockBase {
  @IsMongoId() schemeId: string;
  @IsOptional() @IsInt() @Min(1) amountPaise?: number;
  @IsOptional() @IsBoolean() confirmForfeitBonus?: boolean;
}

/** Gold rate-locked advance: money in today, weight locked at today's rate. */
export class LockedAdvanceDto extends RateLockBase {
  @IsMongoId() customerId: string;
  @IsMongoId() branchId: string;
  @IsInt() @Min(100) amountPaise: number;
  /** PAYMENT = new money received now. ADVANCE_BALANCE = convert part of the customer's ordinary advance. */
  @IsIn(['PAYMENT', 'ADVANCE_BALANCE']) from: 'PAYMENT' | 'ADVANCE_BALANCE';
  @IsOptional() @IsIn(PAY_MODES as unknown as string[]) mode?: PayMode;
  @IsOptional() @IsString() @MaxLength(60) ref?: string;
}

export class GoldPreviewDto {
  @IsIn([22, 18]) karat: 22 | 18;
  @IsOptional() @IsMongoId() branchId?: string;       // locked advance
  @IsOptional() @IsMongoId() schemeId?: string;       // dairy conversion (uses the scheme's branch)
  @IsOptional() @IsInt() @Min(1) amountPaise?: number;
}

/** Gold used on a bill: grams (in mg) taken from one lot. */
export class GoldUseDto {
  @IsMongoId() entitlementId: string;
  @IsInt() @Min(1) goldMg: number;
}

export class ReverseGoldDto {
  @IsString() @MinLength(3) reason: string;
  /** Money was received for a locked advance: say how it was handed back. */
  @IsOptional() @IsIn(PAY_MODES as unknown as string[]) refundMode?: PayMode;
}

export class AdjustGoldDto {
  @IsIn(['CREDIT', 'DEBIT']) type: 'CREDIT' | 'DEBIT';
  @IsInt() @Min(1) goldMg: number;
  @IsString() @MinLength(3) reason: string;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}

export class GoldListQueryDto extends PageQueryDto {
  @IsOptional() @IsMongoId() branchId?: string;
  @IsOptional() @IsMongoId() customerId?: string;
  @IsOptional() @IsIn(['DAIRY_CONVERSION', 'LOCKED_ADVANCE']) type?: string;
  @IsOptional() @IsIn(['ACTIVE', 'EXHAUSTED', 'REVERSED']) status?: string;
}
export class GoldSummaryQueryDto {
  @IsOptional() @IsMongoId() branchId?: string;
}
