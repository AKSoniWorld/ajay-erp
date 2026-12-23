import { IsIn, IsInt, IsMongoId, IsOptional, IsString, Max, MaxLength, Min, MinLength, IsNumber, IsBoolean } from 'class-validator';
import { PageQueryDto } from '../../../common/dto/page-query.dto';

const MG = 100_000_000;
class MetalFields {
  @IsIn(['GOLD', 'SILVER']) metal: 'GOLD' | 'SILVER';
  @IsOptional() @IsIn([24, 22, 18]) karat?: 24 | 22 | 18;        // gold: gives the purity
  @IsOptional() @IsNumber() @Min(1) @Max(100) purityPct?: number;  // silver (required) or a custom gold purity
  @IsInt() @Min(1) @Max(MG) netMg: number;                         // the weight of metal handed over / handed back
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}
/** Customer hands metal to the shop to keep in their account. rawStock = the physical metal is added to the branch's raw metal stock. */
export class DepositMetalDto extends MetalFields {
  @IsMongoId() customerId: string;
  @IsMongoId() branchId: string;
  @IsOptional() @IsBoolean() toRawStock?: boolean;               // default true
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
/** Customer takes metal back, in any purity: the fine weight taken off their account is weight × purity. */
export class WithdrawMetalDto extends MetalFields {
  @IsMongoId() customerId: string;
  @IsMongoId() branchId: string;
  @IsOptional() @IsBoolean() fromRawStock?: boolean;             // default true
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class AdjustMetalDto {
  @IsMongoId() customerId: string;
  @IsMongoId() branchId: string;
  @IsIn(['GOLD', 'SILVER']) metal: 'GOLD' | 'SILVER';
  @IsInt() @Min(-MG) @Max(MG) fineMg: number;                    // + give, − take away
  @IsString() @MinLength(3) reason: string;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class TransferRawDto {
  @IsMongoId() fromBranchId: string;
  @IsMongoId() toBranchId: string;
  @IsIn(['GOLD', 'SILVER']) metal: 'GOLD' | 'SILVER';
  @IsInt() @Min(1) netMg: number;
  @IsInt() @Min(1) fineMg: number;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class RawTransferListQueryDto extends PageQueryDto { @IsOptional() @IsMongoId() branchId?: string }
