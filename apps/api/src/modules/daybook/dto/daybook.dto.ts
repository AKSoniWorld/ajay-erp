import { IsIn, IsInt, IsMongoId, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { CASH_ENTRY_KINDS } from '../daybook.schema';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export class DayBookQueryDto {
  @IsOptional() @Matches(DAY, { message: 'from must be YYYY-MM-DD' }) from?: string;
  @IsOptional() @Matches(DAY, { message: 'to must be YYYY-MM-DD' }) to?: string;
  @IsOptional() @IsMongoId() branchId?: string;
  @IsOptional() @IsIn(['CASH', 'UPI', 'CARD', 'BANK']) mode?: 'CASH' | 'UPI' | 'CARD' | 'BANK';
  @IsOptional() @IsIn(['json', 'csv', 'pdf']) format?: 'json' | 'csv' | 'pdf';
}
export class CashReportQueryDto {
  @IsMongoId() branchId: string;
  @Matches(DAY, { message: 'day must be YYYY-MM-DD' }) day: string;
  @IsOptional() @IsIn(['json', 'csv', 'pdf']) format?: 'json' | 'csv' | 'pdf';
}
export class CreateCashEntryDto {
  @IsMongoId() branchId: string;
  @IsOptional() @Matches(DAY) day?: string;                    // defaults to today
  @IsIn(CASH_ENTRY_KINDS as unknown as string[]) kind: 'EXPENSE' | 'OTHER_IN' | 'OTHER_OUT';
  @IsIn(['CASH', 'UPI', 'CARD', 'BANK']) mode: 'CASH' | 'UPI' | 'CARD' | 'BANK';
  @IsInt() @Min(100) @Max(100_000_000_00) amountPaise: number;
  @IsOptional() @IsString() @MaxLength(60) category?: string;
  @IsOptional() @IsString() @MaxLength(200) narration?: string;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class VoidCashEntryDto { @IsString() @MinLength(3) reason: string }
export class SetOpeningDto {
  @IsMongoId() branchId: string;
  @Matches(DAY) date: string;
  @IsInt() @Min(0) amountPaise: number;
}
export class CloseDayDto {
  @IsMongoId() branchId: string;
  @Matches(DAY) day: string;
  @IsInt() @Min(0) countedPaise: number;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}
