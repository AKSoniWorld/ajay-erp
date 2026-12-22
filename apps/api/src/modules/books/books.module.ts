import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CustomerAccount, CustomerAccountSchema } from '../accounts/account.schema';
import { DayBookModule } from '../daybook/daybook.module';
import { RawStock, RawStockSchema } from '../exchange/raw.schema';
import { GoldEntitlement, GoldEntitlementSchema } from '../gold/gold.schema';
import { KarigarStock, KarigarStockSchema } from '../karigar/karigar.schema';
import { MetalAccount, MetalAccountSchema } from '../metal/metal.schema';
import { Invoice, InvoiceSchema } from '../pos/invoice.schema';
import { PrintModule } from '../print/print.module';
import { Purchase, PurchaseSchema, Supplier, SupplierSchema } from '../suppliers/supplier.schema';
import { BooksController } from './books.controller';
import { BooksService } from './books.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: Invoice.name, schema: InvoiceSchema }, { name: Purchase.name, schema: PurchaseSchema }, { name: Supplier.name, schema: SupplierSchema }, { name: CustomerAccount.name, schema: CustomerAccountSchema },
    { name: GoldEntitlement.name, schema: GoldEntitlementSchema }, { name: MetalAccount.name, schema: MetalAccountSchema }, { name: KarigarStock.name, schema: KarigarStockSchema }, { name: RawStock.name, schema: RawStockSchema }]), DayBookModule, PrintModule],
  controllers: [BooksController], providers: [BooksService],
})
export class BooksModule {}
