import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsMongoId, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { PageQueryDto } from '../../../common/dto/page-query.dto';
import { HUID_RE } from '../../huid/dto/huid.dto';
import { TRANSFER_STATUSES } from '../transfer.schema';

export class TransferItemDto {
  @IsMongoId() productId: string;
  @IsInt() @Min(1) @Max(1000) qty: number;
}
export class TransferHuidsDto {
  @IsMongoId() productId: string;
  @IsArray() @ArrayMaxSize(1000) @Matches(HUID_RE, { each: true, message: 'Each HUID must be 6 letters/digits' }) huids: string[];
}
export class CreateTransferDto {
  @IsMongoId() fromBranchId: string;
  @IsMongoId() toBranchId: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => TransferItemDto) items: TransferItemDto[];
  @IsOptional() @IsString() @MaxLength(300) note?: string;
  /** Which hallmarked pieces go. Only needed when some pieces of an item with HUIDs stay behind. */
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => TransferHuidsDto) huids?: TransferHuidsDto[];
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class TransferNoteDto { @IsOptional() @IsString() @MaxLength(200) note?: string; }
/** `huids`: which hallmarked pieces go. Only needed when some pieces of an item with HUIDs stay behind. */
export class DispatchDto extends TransferNoteDto {
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => TransferHuidsDto) huids?: TransferHuidsDto[];
}
export class TransferReasonDto { @IsString() @MinLength(3) @MaxLength(200) reason: string; }
export class TransferQueryDto extends PageQueryDto {
  @IsOptional() @IsIn(TRANSFER_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsMongoId() branchId?: string;   // either side of the transfer
  @IsOptional() @IsIn(['true']) waiting?: string;  // only those that wait for an answer of this user's branches
}
