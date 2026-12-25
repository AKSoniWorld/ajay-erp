import { PartialType } from '@nestjs/mapped-types';
import { IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { GSTIN_REGEX, INDIAN_MOBILE_REGEX, PAN_REGEX } from '@ajay/shared';

/** Capitals without spaces; an empty text means no PAN. */
export const cleanPan = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.replace(/\s/g, '').toUpperCase() || null : value);

export class CreateCustomerDto {
  @IsString() @MinLength(2) name: string;
  @Matches(INDIAN_MOBILE_REGEX, { message: 'mobile must be a valid 10-digit Indian number' }) mobile: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
  /** Optional; null or an empty text removes it. */
  @IsOptional() @Transform(cleanPan) @Matches(PAN_REGEX, { message: 'PAN must be 5 letters, 4 digits and 1 letter, like ABCDE1234F' }) pan?: string | null;
  /** Optional; null or an empty text removes it. */
  @IsOptional() @Transform(cleanPan) @Matches(GSTIN_REGEX, { message: 'A GSTIN has 15 characters, like 20ABCDE1234F1Z5' }) gstin?: string | null;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'dob must be YYYY-MM-DD' }) dob?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'anniversary must be YYYY-MM-DD' }) anniversary?: string;
  @IsOptional() @IsBoolean() smsOptOut?: boolean;
}
export class UpdateCustomerDto extends PartialType(CreateCustomerDto) {}
