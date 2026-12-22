import { IsIn, IsMongoId, IsOptional, Matches } from 'class-validator';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export class BooksQueryDto {
  @IsOptional() @Matches(DAY, { message: 'from must be YYYY-MM-DD' }) from?: string;
  @IsOptional() @Matches(DAY, { message: 'to must be YYYY-MM-DD' }) to?: string;
  @IsOptional() @IsMongoId() branchId?: string;
  @IsOptional() @IsIn(['day', 'month', 'year', 'fy']) granularity?: 'day' | 'month' | 'year' | 'fy';
  @IsOptional() @IsIn(['json', 'csv', 'pdf']) format?: 'json' | 'csv' | 'pdf';
}
