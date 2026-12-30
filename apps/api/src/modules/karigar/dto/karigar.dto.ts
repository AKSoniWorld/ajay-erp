import { IsBoolean, IsIn, IsInt, IsMongoId, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { OptionalMobile } from '../../../common/dto/mobile';
import { PageQueryDto } from '../../../common/dto/page-query.dto';
import { PAY_MODES, PayMode } from '@ajay/shared';

const MG = 100_000_000;
export class CreateKarigarDto {
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @OptionalMobile() mobile?: string;
  @IsOptional() @IsString() @MaxLength(200) address?: string;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}
export class UpdateKarigarDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) name?: string;
  @OptionalMobile() mobile?: string;
  @IsOptional() @IsString() @MaxLength(200) address?: string;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}
export class CreateJobDto {
  @IsMongoId() karigarId: string;
  @IsMongoId() branchId: string;
  @IsString() @MinLength(2) @MaxLength(200) description: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) dueDate?: string;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
class MetalFields {
  @IsIn(['GOLD', 'SILVER']) metal: 'GOLD' | 'SILVER';
  @IsOptional() @IsIn([24, 22, 18]) karat?: 24 | 22 | 18;            // gold: gives the purity
  @IsOptional() @Min(1) @Max(100) purityPct?: number;                // silver (required) or a custom gold purity
  @IsInt() @Min(1) @Max(MG) netMg: number;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}
/** Metal given to the karigar. fromRawStock = take it out of the branch's raw (old) metal stock. */
export class IssueMetalDto extends MetalFields {
  @IsOptional() @IsBoolean() fromRawStock?: boolean;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class ReturnMetalDto extends MetalFields {
  @IsOptional() @IsBoolean() toRawStock?: boolean;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
/** Finished goods back from the karigar, with the labour charge. They always go into the branch's combined stock (category and number of pieces needed), so they are never "lost" between the karigar and the shop. */
export class ReceiveGoodsDto extends MetalFields {
  @IsOptional() @IsInt() @Min(0) labourPaise?: number;
  @IsMongoId() categoryId: string;
  @IsInt() @Min(1) pieces: number;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class KarigarStockQueryDto {
  @IsOptional() @IsMongoId() branchId?: string;
  @IsOptional() @IsMongoId() karigarId?: string;
}
export class PayKarigarDto {
  @IsMongoId() branchId: string;
  @IsInt() @Min(100) amountPaise: number;
  @IsIn(PAY_MODES as unknown as string[]) mode: PayMode;
  @IsOptional() @IsMongoId() jobId?: string;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class JobListQueryDto extends PageQueryDto {
  @IsOptional() @IsMongoId() karigarId?: string;
  @IsOptional() @IsMongoId() branchId?: string;
  @IsOptional() @IsIn(['OPEN', 'CLOSED']) status?: string;
}
export class KarigarListQueryDto extends PageQueryDto { @IsOptional() @IsString() q?: string }
