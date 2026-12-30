import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsMongoId, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { ORDER_STATUSES, PAY_MODES, PHOTO_URL, PayMode } from '@ajay/shared';
import { PageQueryDto } from '../../../common/dto/page-query.dto';

const MG = 100_000_000, DAY = /^\d{4}-\d{2}-\d{2}$/, MONEY = 100_000_000_000;   // 100 kg, ₹100 crore: typing mistakes stop here

export class OrderItemDto {
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @IsIn(['GOLD', 'SILVER']) metal: 'GOLD' | 'SILVER';
  @IsOptional() @IsIn([24, 22, 18]) karat?: 24 | 22 | 18;
  @IsOptional() @IsNumber() @Min(1) @Max(100) purityPct?: number;
  @IsInt() @Min(1) @Max(100) pieces: number;
  @IsOptional() @IsInt() @Min(1) @Max(MG) weightMg?: number;            // estimate, all pieces together
}
export class OrderMoneyDto {
  @IsInt() @Min(1) @Max(MONEY) amountPaise: number;
  @IsIn(PAY_MODES as unknown as string[]) mode: PayMode;
  @IsOptional() @IsString() @MaxLength(60) ref?: string;
}
class OrderDetailsDto {
  @IsOptional() @IsInt() @Min(0) @Max(MONEY) estimatePaise?: number | null;
  @IsOptional() @IsString() @MaxLength(500) remark?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(8) @Matches(PHOTO_URL, { each: true, message: 'Unknown photo address' }) designs?: string[];
}
export class CreateOrderDto extends OrderDetailsDto {
  @IsMongoId() branchId: string;
  @IsMongoId() customerId: string;
  @ValidateNested() @Type(() => OrderItemDto) item: OrderItemDto;
  @Matches(DAY, { message: 'Choose the delivery date' }) deliveryDate: string;
  @IsOptional() @ValidateNested() @Type(() => OrderMoneyDto) advance?: OrderMoneyDto;
  @IsOptional() @IsMongoId() karigarId?: string;                         // given to him right away (owner, admin)
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class UpdateOrderDto extends OrderDetailsDto {
  @IsOptional() @ValidateNested() @Type(() => OrderItemDto) item?: OrderItemDto;
  @IsOptional() @Matches(DAY, { message: 'Choose the delivery date' }) deliveryDate?: string;
}
export class OrderAdvanceDto extends OrderMoneyDto {
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class AssignOrderDto {
  @IsMongoId() karigarId: string;
  @IsOptional() @Matches(DAY) dueDate?: string;                          // when the karigar has to bring it; without it, the delivery date
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class ReadyOrderDto {
  @IsInt() @Min(1) @Max(MG) netMg: number;                               // all pieces together
  @IsOptional() @IsInt() @Min(1) @Max(MG) grossMg?: number;
  @IsOptional() @IsInt() @Min(0) @Max(MONEY) labourPaise?: number;       // what the karigar gets
  @IsOptional() @IsBoolean() closeJob?: boolean;                         // everything is settled with him: what is missing is the wastage
  @IsOptional() @Matches(PHOTO_URL, { message: 'Unknown photo address' }) photo?: string;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class ReworkOrderDto {
  @IsOptional() @IsString() @MaxLength(200) note?: string;
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class CancelOrderDto {
  @IsString() @MinLength(3) @MaxLength(200) reason: string;
  @IsOptional() @IsMongoId() categoryId?: string;                        // the piece is finished: it goes into combined stock under this category
  @IsOptional() @IsString() @MaxLength(60) requestId?: string;   // same id sent twice = same entry
}
export class OrderListQueryDto extends PageQueryDto {
  @IsOptional() @IsIn(['OPEN', ...ORDER_STATUSES]) status?: string;      // OPEN = everything that is not billed or cancelled
  @IsOptional() @IsMongoId() branchId?: string;
  @IsOptional() @IsMongoId() customerId?: string;
}
