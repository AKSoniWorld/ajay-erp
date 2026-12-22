import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BranchesModule } from '../branches/branches.module';
import { BulkStock, BulkStockSchema } from '../bulk/bulk.schema';
import { Category, CategorySchema } from '../catalog/category.schema';
import { RawStock, RawStockSchema } from '../exchange/raw.schema';
import { KarigarStock, KarigarStockSchema } from '../karigar/karigar.schema';
import { BranchStock, BranchStockSchema } from '../inventory/stock.schema';
import { StockDashboardController } from './stock-dashboard.controller';
import { StockDashboardService } from './stock-dashboard.service';

@Module({
  imports: [MongooseModule.forFeature([
    { name: BranchStock.name, schema: BranchStockSchema }, { name: BulkStock.name, schema: BulkStockSchema },
    { name: Category.name, schema: CategorySchema }, { name: RawStock.name, schema: RawStockSchema }, { name: KarigarStock.name, schema: KarigarStockSchema },
  ]), BranchesModule],
  controllers: [StockDashboardController],
  providers: [StockDashboardService],
})
export class StockDashboardModule {}
