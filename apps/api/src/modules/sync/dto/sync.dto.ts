import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsMongoId, IsObject, IsOptional, IsString, IsUUID,
  Matches, Max, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';
import { GSTIN_REGEX, PAN_REGEX, PAY_MODES, PayMode } from '@ajay/shared';
import { Mobile } from '../../../common/dto/mobile';
import { PageQueryDto } from '../../../common/dto/page-query.dto';
import { cleanPan } from '../../customers/dto/customer.dto';
import { PaymentDto, QuoteDto } from '../../pos/dto/pos.dto';
import { SYNC_STATUSES } from '../sync.schema';

export class SyncOpDto {
  @IsUUID() clientUuid: string;
  @IsIn(['SALE', 'DAIRY_PAYMENT']) type: 'SALE' | 'DAIRY_PAYMENT';
  @IsObject() payload: Record<string, unknown>;   // validated per type when the operation is processed
}
export class PushDto {
  @IsString() @MinLength(3) @MaxLength(60) deviceId: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => SyncOpDto) ops: SyncOpDto[];
}

export class ClientTotalsDto { @IsInt() finalPayable: number; }
export class InlineCustomerDto {
  @IsString() @MinLength(2) name: string;
  @Mobile() mobile: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @Transform(cleanPan) @Matches(PAN_REGEX, { message: 'PAN must be 5 letters, 4 digits and 1 letter, like ABCDE1234F' }) pan?: string | null;
  @IsOptional() @Transform(cleanPan) @Matches(GSTIN_REGEX, { message: 'A GSTIN has 15 characters, like 20ABCDE1234F1Z5' }) gstin?: string | null;
}
/** A sale rung up on a device while offline. Same lines/exchange/dairy/advance fields as a normal quote. */
export class OfflineSaleDto extends QuoteDto {
  @IsISO8601() offlineAt: string;                                     // when the customer was served — rates of that moment apply
  @IsString() @MaxLength(60) provisionalNo: string;                   // the temporary receipt number printed on the device
  @IsOptional() @ValidateNested() @Type(() => InlineCustomerDto) customer?: InlineCustomerDto;   // new customer made offline
  @IsArray() @ValidateNested({ each: true }) @Type(() => PaymentDto) payments: PaymentDto[];
  @IsOptional() @IsBoolean() allowDue?: boolean;
  @ValidateNested() @Type(() => ClientTotalsDto) clientTotals: ClientTotalsDto;   // what the customer was charged on the device
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
  @IsOptional() @IsBoolean() printPhotos?: boolean;
  @IsOptional() @IsMongoId() orderId?: string;                        // the custom order this bill is for
}
export class OfflineDairyDto {
  @IsMongoId() schemeId: string;
  @IsInt() @Min(1) amountPaise: number;
  @IsIn(PAY_MODES as unknown as string[]) mode: PayMode;
  @IsOptional() @IsString() @MaxLength(60) ref?: string;
  @IsOptional() @IsMongoId() branchId?: string;                       // whose owner reviews it when it cannot be recorded
  @IsOptional() @IsISO8601() offlineAt?: string;                      // when the customer paid
  @IsOptional() @IsString() @MaxLength(60) provisionalNo?: string;    // the number on the slip printed on the device
}

export class PullQueryDto {
  @IsOptional() @IsISO8601() since?: string;
  @IsOptional() @IsMongoId() branchId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(2000) limit?: number;
}
export class OpsQueryDto extends PageQueryDto {
  @IsOptional() @IsIn(SYNC_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsMongoId() branchId?: string;
}
export class ResolveDto { @IsString() @MinLength(3) @MaxLength(300) note: string; }
