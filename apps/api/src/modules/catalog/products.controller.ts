import {
  Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, Req, StreamableFile,
  UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthUser, hasPermission } from '@ajay/shared';
import { memoryStorage } from 'multer';
import { CurrentUser, RequirePermission } from '../../common/decorators';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { InventoryService } from '../inventory/inventory.service';
import { NewProductDto, ProductImagesDto, ProductQueryDto, UpdateProductDto } from './dto/catalog.dto';
import { ProductsService } from './products.service';

const png = (b: Buffer) => new StreamableFile(b, { type: 'image/png' });

@Controller('products')
export class ProductsController {
  constructor(private svc: ProductsService, private inventory: InventoryService) {}

  @Post() @RequirePermission('product.write')
  create(@Body() dto: NewProductDto, @CurrentUser() u: AuthUser) { return this.svc.add(dto, u.id); }

  @Get() @RequirePermission('product.read')
  async list(@Query() q: ProductQueryDto, @CurrentUser() u: AuthUser) {
    const r = await this.svc.list(q), vendors = hasPermission(u.role, 'supplier.manage') ? await this.svc.vendorsOf(r.items) : new Map();
    const items = r.items.map(p => ({ ...p.toJSON(), ...(vendors.has(String(p.supplierId)) && { vendor: vendors.get(String(p.supplierId)) }) }));
    if (!q.branchId) return { ...r, items };
    const ids = r.items.map(p => String(p._id)), qty = await this.inventory.branchQty(q.branchId, ids);   // the branch scope guard has checked branchId
    return { ...r, items: items.map((p, n) => ({ ...p, stockQty: qty.get(ids[n]) ?? 0 })) };
  }

  /** Items without any making charge, and the button that gives them the standard one. */
  @Get('standard-making') @RequirePermission('product.write') withoutMaking() { return this.svc.withoutMaking(); }
  @Post('standard-making') @HttpCode(200) @RequirePermission('product.write') useStandardMaking() { return this.svc.useStandardMaking(); }

  @Get('by-code/:code') @RequirePermission('product.read')
  byCode(@Param('code') code: string) { return this.svc.findByCode(code); }

  @Get(':id') @RequirePermission('product.read')
  async one(@Param('id', ParseObjectIdPipe) id: string, @CurrentUser() u: AuthUser) {
    const p = await this.svc.findOne(id);
    const availability = await this.inventory.availability(id, u.role === 'ADMIN' ? undefined : u.branchIds);
    const vendor = hasPermission(u.role, 'supplier.manage') ? (await this.svc.vendorsOf([p])).get(String(p.supplierId)) : undefined;
    return { ...p.toJSON(), availability, ...(vendor && { vendor }) };
  }

  @Patch(':id') @RequirePermission('product.write')
  async update(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: UpdateProductDto, @Req() req: any) {
    req.auditBefore = (await this.svc.findOne(id)).toJSON();
    return this.svc.update(id, dto);
  }

  @Get(':id/qr.png') @RequirePermission('product.read')
  async qr(@Param('id', ParseObjectIdPipe) id: string) { return png(await this.svc.qrPng(await this.svc.findOne(id))); }

  @Post(':id/images') @RequirePermission('product.write')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 3 * 1024 * 1024, files: 1 } }))
  addImage(@Param('id', ParseObjectIdPipe) id: string, @UploadedFile() file: Express.Multer.File) {
    return this.svc.addImage(id, file);
  }

  /** The order of the photos, and photos to delete. */
  @Put(':id/images') @RequirePermission('product.write')
  setImages(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: ProductImagesDto) { return this.svc.setImages(id, dto.images, dto.remove); }

  @Delete(':id/images/:file') @RequirePermission('product.write')
  removeImage(@Param('id', ParseObjectIdPipe) id: string, @Param('file') file: string) {
    return this.svc.removeImage(id, file);
  }
}
