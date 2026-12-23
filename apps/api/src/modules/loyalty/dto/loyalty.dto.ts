import { IsBoolean, IsInt, IsMongoId, IsNumber, IsOptional, IsString, Max, Min, MinLength, MaxLength } from 'class-validator';

export class LoyaltyConfigDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsNumber() @Min(0) @Max(1000) earnPointsPer100?: number;
  @IsOptional() @IsInt() @Min(1) @Max(1_000_000) redeemPaisePerPoint?: number;
  @IsOptional() @IsInt() @Min(1) @Max(1_000_000) minRedeemPoints?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100) maxRedeemPct?: number;
}
export class AdjustPointsDto {
  @IsMongoId() customerId: string;
  @IsInt() @Min(-1_000_000) @Max(1_000_000) points: number;      // + give, − take away
  @IsString() @MinLength(3) reason: string;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
