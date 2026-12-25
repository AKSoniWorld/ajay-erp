import { Body, Controller, Get, Module, Param, Post } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthUser } from '@ajay/shared';
import { CurrentUser, RequirePermission } from '../../common/decorators';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { BranchesModule } from '../branches/branches.module';
import { BulkModule } from '../bulk/bulk.module';
import { CatalogModule } from '../catalog/catalog.module';
import { Product, ProductSchema } from '../catalog/product.schema';
import { InventoryModule } from '../inventory/inventory.module';
import { SuppliersModule } from '../suppliers/suppliers.module';
import { TransfersModule } from '../transfers/transfers.module';
import { ItemSourceDto } from './item-source.dto';
import { ItemSourceService } from './item-source.service';

/** Owner (of the branch that sold it) and admin. */
@Controller('products/:id/source')
@RequirePermission('supplier.manage')
export class ItemSourceController {
  constructor(private svc: ItemSourceService) {}
  @Get() get(@Param('id', ParseObjectIdPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.get(id, u); }
  @Post() set(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: ItemSourceDto, @CurrentUser() u: AuthUser) { return this.svc.set(id, dto, u); }
}

@Module({
  imports: [MongooseModule.forFeature([{ name: Product.name, schema: ProductSchema }]), BranchesModule, CatalogModule, InventoryModule, BulkModule, SuppliersModule, TransfersModule],
  controllers: [ItemSourceController],
  providers: [ItemSourceService],
})
export class ItemSourceModule {}
