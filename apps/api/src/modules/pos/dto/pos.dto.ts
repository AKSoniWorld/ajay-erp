import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDate, IsIn, IsInt, IsMongoId, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min,
  MinLength, Validate, ValidateNested, ValidatorConstraint, ValidatorConstraintInterface, ValidationArguments,
} from 'class-validator';
import { PageQueryDto } from '../../../common/dto/page-query.dto';
import { DairyUseDto } from '../../dairy/dto/dairy.dto';
import { GoldUseDto } from '../../gold/dto/gold.dto';
import { ExchangeItemDto } from '../../exchange/dto/exchange.dto';
import { PAY_MODES, PHOTO_URL, PayMode } from '@ajay/shared';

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

/** Basic details of an item that is sold although it is not in the system. */
export class NewItemDto {
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @IsIn(['GOLD', 'SILVER', 'DIAMOND']) metal: 'GOLD' | 'SILVER' | 'DIAMOND';
  @IsOptional() @IsIn([24, 22, 18]) karat?: 24 | 22 | 18;                          // needed for gold
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(100) purityPct?: number;   // needed for silver and diamond
  @IsInt() @Min(1) @Max(100_000_000) grossMg: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000) netMg?: number;                 // the same as gross when left out
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000_000) stoneValuePaise?: number;
  @IsOptional() @Matches(/^\d{4,8}$/) hsn?: string;
}

export class LineDto {
  /** For an item that is not in the system: a new id made by the till, together with `newItem`. */
  @IsMongoId() productId: string;
  @IsOptional() @ValidateNested() @Type(() => NewItemDto) newItem?: NewItemDto;
  /** A photo of this piece, uploaded for this bill. Without it the product's main photo is used. */
  @IsOptional() @Matches(PHOTO_URL, { message: 'Unknown photo address' }) photo?: string;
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
  /** Photos of the jewellery on the printed bill. Yes, unless it is switched off for this bill. */
  @IsOptional() @IsBoolean() printPhotos?: boolean;
  /** The custom order this bill is for. */
  @IsOptional() @IsMongoId() orderId?: string;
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
  @IsOptional() @IsBoolean() printPhotos?: boolean;
  @IsOptional() @IsMongoId() orderId?: string | null;                                              // null: not for an order after all
}

export class PaymentDto {
  @IsIn(PAY_MODES as unknown as string[]) mode: PayMode;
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

/** An item that came back. `huids`: which pieces, when only some of them came back. */
export class ReturnLineDto {
  @IsMongoId() productId: string;
  @IsInt() @Min(1) @Max(100) qty: number;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @Matches(/^[A-Za-z0-9]{6}$/, { each: true, message: 'Each HUID must be 6 letters/digits' }) huids?: string[];
}
/** What a return would come to. Without `lines`: everything that is still with the customer. */
export class ReturnQuoteDto {
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ReturnLineDto) lines?: ReturnLineDto[];
}
export class CreditNoteDto extends ReturnQuoteDto {
  @IsString() @MinLength(3) @MaxLength(300) reason: string;
  /** Money paid back now. */
  @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => PaymentDto) refunds: PaymentDto[];
  /** The part that is kept as the customer's advance, and the part that is taken off what he owes. */
  @IsOptional() @IsInt() @Min(0) @Max(Number.MAX_SAFE_INTEGER) advancePaise?: number;
  @IsOptional() @IsInt() @Min(0) @Max(Number.MAX_SAFE_INTEGER) duePaise?: number;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same credit note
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
