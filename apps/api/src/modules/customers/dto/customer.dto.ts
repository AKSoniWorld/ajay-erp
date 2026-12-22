import { PartialType } from '@nestjs/mapped-types';
import { IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { INDIAN_MOBILE_REGEX } from '@ajay/shared';

export class CreateCustomerDto {
  @IsString() @MinLength(2) name: string;
  @Matches(INDIAN_MOBILE_REGEX, { message: 'mobile must be a valid 10-digit Indian number' }) mobile: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'dob must be YYYY-MM-DD' }) dob?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'anniversary must be YYYY-MM-DD' }) anniversary?: string;
  @IsOptional() @IsBoolean() smsOptOut?: boolean;
}
export class UpdateCustomerDto extends PartialType(CreateCustomerDto) {}
