import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDate, IsIn, IsInt, IsMongoId, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min,
  MinLength, Validate, ValidateNested, ValidatorConstraint, ValidatorConstraintInterface, ValidationArguments,
} from 'class-validator';
import { PageQueryDto } from '../../../common/dto/page-query.dto';
import { DairyUseDto } from '../../dairy/dto/dairy.dto';
import { GoldUseDto } from '../../gold/dto/gold.dto';
import { ExchangeItemDto } from '../../exchange/dto/exchange.dto';

@ValidatorConstraint({ name: 'makingChargePair', async: false })
class MakingChargePairConstraint implements ValidatorConstraintInterface {
  validate(_: unknown, args: ValidationArguments) {
    const line = args.object as LineDto;
    return (line.makingType === undefined) === (line.makingValue === undefined);
  }

  defaultMessage() {
    return 'Making charge method and value must be supplied together';
  }
}

export class LineDto {
  @IsMongoId() productId: string;
  @IsOptional() @IsInt() @Min(1) @Max(100) qty?: number;
  /** HUIDs of the pieces sold (one per piece). Required for items marked "HUID required". */
  @IsOptional() @IsArray() @ArrayMaxSize(100) @Matches(/^[A-Za-z0-9]{6}$/, { each: true, message: 'Each HUID must be 6 letters/digits' }) huids?: string[];

  @IsOptional() @IsIn(['PER_GRAM', 'FLAT', 'PERCENT'])
  @Validate(MakingChargePairConstraint)
  makingType?: 'PER_GRAM' | 'FLAT' | 'PERCENT';

  @IsOptional() @IsInt() @Min(0)
  @Validate(MakingChargePairConstraint)
  makingValue?: number;
}

/** A rate typed in for THIS bill only (paise per gram, by grade). Needs the invoice.rate.edit permission. */
export class RateOverrideDto {
  @IsOptional() @IsInt() @Min(1) @Max(100_000_000) GOLD_24K?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100_000_000) GOLD_22K?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100_000_000) GOLD_18K?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100_000_000) SILVER?: number;
}

export class QuoteDto {
  @IsMongoId() branchId: string;
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => LineDto) lines: LineDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => ExchangeItemDto) exchanges?: ExchangeItemDto[];
  @IsOptional() @IsMongoId() customerId?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(3) @ValidateNested({ each: true }) @Type(() => DairyUseDto) dairy?: DairyUseDto[];
  /** Gold entitlement used on this bill: grams taken from each lot (valued at the bill's rate for that purity). */
  @IsOptional() @IsArray() @ArrayMaxSize(6) @ValidateNested({ each: true }) @Type(() => GoldUseDto) gold?: GoldUseDto[];
  /** Loyalty points the customer uses on this bill (worth points × the programme's rate). */
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) loyaltyPoints?: number;
  /** Fine gold (mg) taken from the customer's metal account to pay for this bill. */
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000) metalAccountFineMg?: number;
  @IsOptional() @IsInt() @Min(0) advancePaise?: number;
  @IsOptional() @IsInt() @Min(0) @Max(Number.MAX_SAFE_INTEGER) discountPaise?: number;
  @IsOptional() @IsIn(['GST', 'NON_GST']) taxMode?: 'GST' | 'NON_GST';
  @IsOptional() @ValidateNested() @Type(() => RateOverrideDto) rateOverrides?: RateOverrideDto;
}

export class CreateDraftDto extends QuoteDto {
  @IsOptional() @IsMongoId() customerId?: string;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
  @IsOptional() @IsUUID() clientUuid?: string;
}

export class UpdateDraftDto {
  @IsOptional() @IsMongoId() customerId?: string;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => LineDto) lines?: LineDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => ExchangeItemDto) exchanges?: ExchangeItemDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(3) @ValidateNested({ each: true }) @Type(() => DairyUseDto) dairy?: DairyUseDto[];
  /** Gold entitlement used on this bill: grams taken from each lot (valued at the bill's rate for that purity). */
  @IsOptional() @IsArray() @ArrayMaxSize(6) @ValidateNested({ each: true }) @Type(() => GoldUseDto) gold?: GoldUseDto[];
  /** Loyalty points the customer uses on this bill (worth points × the programme's rate). */
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) loyaltyPoints?: number;
  /** Fine gold (mg) taken from the customer's metal account to pay for this bill. */
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000) metalAccountFineMg?: number;
  @IsOptional() @IsInt() @Min(0) advancePaise?: number;
  @IsOptional() @IsInt() @Min(0) @Max(Number.MAX_SAFE_INTEGER) discountPaise?: number;
  @IsOptional() @IsIn(['GST', 'NON_GST']) taxMode?: 'GST' | 'NON_GST';
  @IsOptional() @ValidateNested() @Type(() => RateOverrideDto) rateOverrides?: RateOverrideDto;   // {} clears a manual rate
}

export class PaymentDto {
  @IsIn(['CASH', 'UPI', 'CARD']) mode: 'CASH' | 'UPI' | 'CARD';
  @IsInt() @Min(1) amountPaise: number;
  @IsOptional() @IsString() @MaxLength(60) ref?: string;
}

export class FinalizeDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => PaymentDto) payments: PaymentDto[];
  @IsOptional() @IsBoolean() allowDue?: boolean;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class CancelDto {
  @IsString() @MinLength(3) reason: string;
}

export class CreditNoteDto {
  @IsString() @MinLength(3) reason: string;
  @IsArray() @ValidateNested({ each: true }) @Type(() => PaymentDto) refunds: PaymentDto[];
}

export class SearchQueryDto {
  @IsMongoId() branchId: string;
  @IsOptional() @IsString() q?: string;
  @IsOptional() @IsString() code?: string;
}

export class InvoiceQueryDto extends PageQueryDto {
  @IsOptional() @IsMongoId() branchId?: string;
  @IsOptional() @IsIn(['DRAFT', 'FINAL', 'CANCELLED']) status?: string;
  @IsOptional() @IsIn(['SALE', 'CREDIT_NOTE']) type?: string;
  @IsOptional() @IsIn(['GST', 'NON_GST']) taxMode?: string;
  @IsOptional() @Type(() => Date) @IsDate() from?: Date;
  @IsOptional() @Type(() => Date) @IsDate() to?: Date;
}
