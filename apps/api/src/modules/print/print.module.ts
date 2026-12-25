import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BranchesModule } from '../branches/branches.module';
import { Product, ProductSchema } from '../catalog/product.schema';
import { InvoiceTemplate, InvoiceTemplateSchema } from './template.schema';
import { PdfService } from './pdf.service';
import { PrintController } from './print.controller';
import { TagService } from './tag.service';
import { TemplatesController } from './templates.controller';
import { TemplatesService } from './templates.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: Product.name, schema: ProductSchema }, { name: InvoiceTemplate.name, schema: InvoiceTemplateSchema }]), BranchesModule],
  controllers: [PrintController, TemplatesController],
  providers: [PdfService, TagService, TemplatesService],
  exports: [PdfService, TemplatesService],
})
export class PrintModule {}
