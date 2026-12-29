import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { RequirePermission } from '../../common/decorators';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { CategoriesService } from './categories.service';
import { CreateCategoryDto, CreateSubcategoryDto, PictureQueryDto, UpdateCategoryDto } from './dto/catalog.dto';

@Controller()
export class CategoriesController {
  constructor(private svc: CategoriesService) {}

  @Get('categories') @RequirePermission('product.read') tree() { return this.svc.tree(); }

  @Post('categories') @RequirePermission('product.write')
  create(@Body() dto: CreateCategoryDto) { return this.svc.create(dto); }

  @Post('subcategories') @RequirePermission('product.write')
  createSub(@Body() dto: CreateSubcategoryDto) { return this.svc.create(dto, dto.categoryId); }

  @Patch(['categories/:id', 'subcategories/:id']) @RequirePermission('product.write')
  update(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: UpdateCategoryDto) { return this.svc.update(id, dto); }

  /** Subcategories such as "Ladies Ring", which are a group now. */
  @Get('categories/groups') @RequirePermission('product.write') groups() { return this.svc.groupSubcategories(); }
  @Post('categories/groups') @HttpCode(200) @RequirePermission('product.write') turnIntoGroups() { return this.svc.turnIntoGroups(); }

  /** The picture of a category or subcategory, for some places or everywhere. */
  @Post('categories/:id/image') @HttpCode(200) @RequirePermission('product.write')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 3 * 1024 * 1024, files: 1 } }))
  setImage(@Param('id', ParseObjectIdPipe) id: string, @Query() q: PictureQueryDto, @UploadedFile() file: Express.Multer.File) { return this.svc.setPhoto(id, file, q.places); }

  @Delete('categories/:id/image') @RequirePermission('product.write')
  removeImage(@Param('id', ParseObjectIdPipe) id: string, @Query() q: PictureQueryDto) { return this.svc.removePhoto(id, q.places); }
}
