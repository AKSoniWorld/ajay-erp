import { IsBoolean, IsIn, IsMongoId, IsObject, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/dto/page-query.dto';
import { MESSAGE_KINDS } from '../message.schema';

export class SendMessageDto {
  @IsMongoId() customerId: string;
  @IsString() @MinLength(3) @MaxLength(320) body: string;
  @IsOptional() @IsMongoId() branchId?: string;
}
export class MessageListQueryDto extends PageQueryDto {
  @IsOptional() @IsIn(['QUEUED', 'SENDING', 'SENT', 'FAILED', 'SKIPPED']) status?: string;
  @IsOptional() @IsIn(MESSAGE_KINDS as unknown as string[]) kind?: string;
  @IsOptional() @IsMongoId() customerId?: string;
}
export class MessageSettingsDto {
  @IsOptional() @IsObject() enabled?: Record<string, boolean>;
  @IsOptional() @IsObject() templates?: Record<string, string>;
  @IsOptional() @IsObject() templateIds?: Record<string, string>;
}
export class SetOptOutDto { @IsBoolean() smsOptOut: boolean }
