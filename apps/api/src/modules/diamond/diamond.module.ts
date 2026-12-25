import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BranchesModule } from '../branches/branches.module';
import { CatalogModule } from '../catalog/catalog.module';
import { Product, ProductSchema } from '../catalog/product.schema';
import { InventoryModule } from '../inventory/inventory.module';
import { NumberingModule } from '../numbering/numbering.module';
import { DiamondController } from './diamond.controller';
import { Diamond, DiamondJewellery, DiamondJewellerySchema, DiamondSchema } from './diamond.schema';
import { DiamondService } from './diamond.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: Diamond.name, schema: DiamondSchema }, { name: DiamondJewellery.name, schema: DiamondJewellerySchema }, { name: Product.name, schema: ProductSchema }]),
    BranchesModule, CatalogModule, InventoryModule, NumberingModule],
  controllers: [DiamondController],
  providers: [DiamondService],
  exports: [DiamondService],
})
export class DiamondModule {}
