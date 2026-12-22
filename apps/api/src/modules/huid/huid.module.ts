import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Product, ProductSchema } from '../catalog/product.schema';
import { BranchStock, BranchStockSchema } from '../inventory/stock.schema';
import { HuidController } from './huid.controller';
import { Huid, HuidSchema } from './huid.schema';
import { HuidService } from './huid.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: Huid.name, schema: HuidSchema }, { name: Product.name, schema: ProductSchema }, { name: BranchStock.name, schema: BranchStockSchema }])],
  controllers: [HuidController],
  providers: [HuidService],
  exports: [HuidService],
})
export class HuidModule {}
