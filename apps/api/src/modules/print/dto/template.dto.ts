import { PAPERS, Paper } from '@ajay/shared';
import { IsIn, IsMongoId, IsObject, IsOptional } from 'class-validator';

export class SaveTemplateDto { @IsObject() config: Record<string, unknown> }
export class PreviewTemplateDto {
  @IsObject() config: Record<string, unknown>;
  @IsOptional() @IsIn(PAPERS as unknown as string[]) paper?: Paper;
  @IsOptional() @IsIn(['GST', 'NON_GST']) taxMode?: 'GST' | 'NON_GST';
  @IsOptional() @IsMongoId() branchId?: string;       // whose name, address and GSTIN the sample shows
}
