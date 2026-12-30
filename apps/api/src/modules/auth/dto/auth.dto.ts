import { IsString, MinLength } from 'class-validator';
import { Mobile } from '../../../common/dto/mobile';

export class LoginDto {
  @Mobile() mobile: string;
  @IsString() @MinLength(1) password: string;
}
export class RefreshDto { @IsString() @MinLength(10) refreshToken: string; }
