import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsMongoId, IsOptional, IsString, Matches, MinLength } from 'class-validator';
import { HUID_STATUSES } from '../huid.schema';
import { PageQueryDto } from '../../../common/dto/page-query.dto';

export const HUID_RE = /^[A-Za-z0-9]{6}$/;
export class RegisterHuidDto {
  @IsMongoId() productId: string;
  @IsMongoId() branchId: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @Matches(HUID_RE, { each: true, message: 'Each HUID must be 6 letters/digits' }) huids: string[];
}
export class HuidListQueryDto extends PageQueryDto {
  @IsOptional() @IsMongoId() productId?: string;
  @IsOptional() @IsMongoId() branchId?: string;
  @IsOptional() @IsIn(HUID_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsString() q?: string;
}
export class VoidHuidDto { @IsString() @MinLength(3) reason: string }
