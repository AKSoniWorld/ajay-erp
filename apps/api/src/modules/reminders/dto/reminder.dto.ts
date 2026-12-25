import { IsIn, IsInt, IsMongoId, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Type } from 'class-transformer';

export class ReminderQueryDto {
  @IsOptional() @IsMongoId() branchId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(60) days?: number;      // look-ahead window (default 7)
}
export class CreateReminderDto {
  @IsString() @MinLength(2) @MaxLength(120) title: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) dueDate: string;
  @IsOptional() @IsMongoId() customerId?: string;
  @IsOptional() @IsMongoId() branchId?: string;
}
/** Send the customer an SMS for one reminder. The wording and figures are built on the server from the real record. */
export class SendReminderDto {
  @IsIn(['BIRTHDAY', 'ANNIVERSARY', 'DAIRY_DUE', 'DUE_PAYMENT', 'LOAN_DUE']) kind: 'BIRTHDAY' | 'ANNIVERSARY' | 'DAIRY_DUE' | 'DUE_PAYMENT' | 'LOAN_DUE';
  @IsMongoId() customerId: string;
  @IsOptional() @IsMongoId() schemeId?: string;
  @IsOptional() @IsMongoId() loanId?: string;
}
