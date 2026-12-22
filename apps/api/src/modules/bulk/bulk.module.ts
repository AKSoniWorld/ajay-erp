import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BranchesModule } from '../branches/branches.module';
import { CatalogModule } from '../catalog/catalog.module';
import { Category, CategorySchema } from '../catalog/category.schema';
import { Product, ProductSchema } from '../catalog/product.schema';
import { InventoryModule } from '../inventory/inventory.module';
import { NumberingModule } from '../numbering/numbering.module';
import { BulkController } from './bulk.controller';
import { BulkMovement, BulkMovementSchema, BulkStock, BulkStockSchema } from './bulk.schema';
import { BulkService } from './bulk.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: BulkStock.name, schema: BulkStockSchema }, { name: BulkMovement.name, schema: BulkMovementSchema },
      { name: Product.name, schema: ProductSchema }, { name: Category.name, schema: CategorySchema },
    ]),
    BranchesModule, CatalogModule, InventoryModule, NumberingModule,
  ],
  controllers: [BulkController],
  providers: [BulkService],
  exports: [BulkService],
})
export class BulkModule {}
