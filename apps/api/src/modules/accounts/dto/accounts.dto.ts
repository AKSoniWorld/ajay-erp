import { IsIn, IsInt, IsMongoId, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/dto/page-query.dto';
import { PAY_MODES, PayMode } from '@ajay/shared';

export class AdvanceDto {
  @IsMongoId() branchId: string;                 // receipt numbering
  @IsInt() @Min(1) amountPaise: number;
  @IsIn(PAY_MODES as unknown as string[]) mode: PayMode;
  @IsOptional() @IsString() @MaxLength(60) ref?: string;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class AdvanceRefundDto {
  @IsOptional() @IsMongoId() branchId?: string;                 // where the money is paid out (for the day book)
  @IsInt() @Min(1) amountPaise: number;
  @IsIn(PAY_MODES as unknown as string[]) mode: PayMode;
  @IsString() @MinLength(3) reason: string;
  @IsOptional() @IsString() @MaxLength(60) ref?: string;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class DuePaymentDto {
  @IsMongoId() branchId: string;
  @IsInt() @Min(1) amountPaise: number;
  @IsIn(PAY_MODES as unknown as string[]) mode: PayMode;
  @IsOptional() @IsString() @MaxLength(60) ref?: string;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class AccountAdjustDto {
  @IsIn(['ADVANCE', 'DUE']) account: 'ADVANCE' | 'DUE';
  @IsIn(['INCREASE', 'DECREASE']) type: 'INCREASE' | 'DECREASE';   // DECREASE on DUE = write-off
  @IsInt() @Min(1) amountPaise: number;
  @IsString() @MinLength(3) reason: string;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class StatementQueryDto extends PageQueryDto {
  @IsIn(['ADVANCE', 'DUE', 'DAIRY', 'PURCHASES', 'EXCHANGES']) account: 'ADVANCE' | 'DUE' | 'DAIRY' | 'PURCHASES' | 'EXCHANGES';
}
