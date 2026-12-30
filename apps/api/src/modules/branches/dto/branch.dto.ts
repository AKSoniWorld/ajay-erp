import { OmitType, PartialType } from '@nestjs/mapped-types';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { GSTIN_REGEX, MakingType, PAPERS, Paper, UPI_ID_REGEX } from '@ajay/shared';
import { OptionalMobile } from '../../../common/dto/mobile';

export class PrinterDto {
  @IsIn(['40x25', '50x25']) tagSize: '40x25' | '50x25';
  @IsIn(['usb', 'bluetooth', 'agent']) connection: 'usb' | 'bluetooth' | 'agent';
  @IsOptional() @IsString() deviceName?: string;
  @IsOptional() @IsIn(['ESCPOS', 'TSPL']) language?: 'ESCPOS' | 'TSPL';   // label printers: ESC/POS or TSPL
}

export class CreateBranchDto {
  @Matches(/^[A-Za-z0-9]{2,6}$/) code: string;
  @IsString() name: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @Matches(GSTIN_REGEX) gstin?: string;
  @IsOptional() @IsString() state?: string;
  @Matches(/^[A-Za-z0-9]{2,6}$/) invoicePrefix: string;
  @OptionalMobile() whatsappNumber?: string;
  @IsOptional() @IsIn(['AMOUNT', 'AMOUNT_AND_FINE_WEIGHT']) exchangeDisplay?: 'AMOUNT' | 'AMOUNT_AND_FINE_WEIGHT';
  @IsOptional() @IsIn(PAPERS as unknown as string[]) invoicePaper?: Paper;
  @IsOptional() @IsIn(PAPERS as unknown as string[]) receiptPaper?: Paper;
  @IsOptional() @IsBoolean() gstRegistered?: boolean;   // false = unregistered branch (bill of supply only)
  @IsOptional() @ValidateNested() @Type(() => PrinterDto) printer?: PrinterDto;
}

// code & invoicePrefix are immutable once created (invoice numbering depends on them).
export class UpdateBranchDto extends PartialType(OmitType(CreateBranchDto, ['code', 'invoicePrefix'] as const)) {
  @IsOptional() @IsBoolean() active?: boolean;
}

/** The staff discount limit. null (or left out) = no limit of that kind. */
export class StaffDiscountDto {
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) maxPct?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000_00) maxPaise?: number | null;
}

export class MakingDto {
  @IsIn(['PER_GRAM', 'FLAT', 'PERCENT']) makingType: MakingType;
  @IsInt() @Min(0) @Max(100_000_00) makingValue: number;            // paise, or hundredths of a percent
}
/** The making charge of all items without one of their own. null (or left out) = none for this metal. */
export class StandardMakingDto {
  @IsOptional() @ValidateNested() @Type(() => MakingDto) GOLD?: MakingDto | null;
  @IsOptional() @ValidateNested() @Type(() => MakingDto) SILVER?: MakingDto | null;
  @IsOptional() @ValidateNested() @Type(() => MakingDto) DIAMOND?: MakingDto | null;
}

/** The branch's UPI ID for the payment QR. null (or an empty text) removes it. */
export class UpiDto {
  @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value)) @Matches(UPI_ID_REGEX, { message: 'A UPI ID looks like shopname@bank' }) id?: string | null;
  /** The name the customer's app shows while paying. */
  @IsOptional() @IsString() @MaxLength(60) name?: string;
}
