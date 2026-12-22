import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CustomerLedger, CustomerLedgerSchema } from '../accounts/account.schema';
import { BranchesModule } from '../branches/branches.module';
import { Customer, CustomerSchema } from '../customers/customer.schema';
import { DairyPayment, DairyPaymentSchema } from '../dairy/dairy.schema';
import { GoldEntitlement, GoldEntitlementSchema } from '../gold/gold.schema';
import { NumberingModule } from '../numbering/numbering.module';
import { Invoice, InvoiceSchema } from '../pos/invoice.schema';
import { PrintModule } from '../print/print.module';
import { Supplier, SupplierLedger, SupplierLedgerSchema, SupplierSchema } from '../suppliers/supplier.schema';
import { CashClose, CashCloseSchema, CashEntry, CashEntrySchema, CashOpening, CashOpeningSchema } from './daybook.schema';
import { DayBookController } from './daybook.controller';
import { DayBookService } from './daybook.service';

@Module({
  imports: [MongooseModule.forFeature([
    { name: Invoice.name, schema: InvoiceSchema }, { name: CustomerLedger.name, schema: CustomerLedgerSchema }, { name: DairyPayment.name, schema: DairyPaymentSchema },
    { name: SupplierLedger.name, schema: SupplierLedgerSchema }, { name: Supplier.name, schema: SupplierSchema }, { name: GoldEntitlement.name, schema: GoldEntitlementSchema },
    { name: Customer.name, schema: CustomerSchema }, { name: CashEntry.name, schema: CashEntrySchema }, { name: CashOpening.name, schema: CashOpeningSchema }, { name: CashClose.name, schema: CashCloseSchema }]),
    BranchesModule, NumberingModule, PrintModule],
  controllers: [DayBookController],
  providers: [DayBookService],
  exports: [DayBookService],
})
export class DayBookModule {}
