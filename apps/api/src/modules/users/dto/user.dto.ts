import { OmitType, PartialType } from '@nestjs/mapped-types';
import { ArrayUnique, IsArray, IsBoolean, IsIn, IsOptional, IsString, MinLength } from 'class-validator';
import { ROLES, Role } from '@ajay/shared';
import { Mobile } from '../../../common/dto/mobile';

export class CreateUserDto {
  @IsString() @MinLength(2) name: string;
  @Mobile() mobile: string;
  @IsString() @MinLength(8) password: string;
  @IsIn(ROLES as unknown as string[]) role: Role;
  @IsOptional() @IsArray() @ArrayUnique() @IsString({ each: true }) branchIds?: string[];
}
export class UpdateUserDto extends PartialType(OmitType(CreateUserDto, ['mobile'] as const)) {
  @IsOptional() @IsBoolean() active?: boolean;
}
