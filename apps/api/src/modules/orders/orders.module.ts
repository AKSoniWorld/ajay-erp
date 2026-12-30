import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AccountsModule } from '../accounts/accounts.module';
import { BranchesModule } from '../branches/branches.module';
import { BulkModule } from '../bulk/bulk.module';
import { CustomersModule } from '../customers/customers.module';
import { KarigarModule } from '../karigar/karigar.module';
import { NumberingModule } from '../numbering/numbering.module';
import { PrintModule } from '../print/print.module';
import { CustomOrder, CustomOrderSchema } from './order.schema';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: CustomOrder.name, schema: CustomOrderSchema }]), AccountsModule, BranchesModule, BulkModule, CustomersModule, KarigarModule, NumberingModule, PrintModule],
  controllers: [OrdersController],
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
