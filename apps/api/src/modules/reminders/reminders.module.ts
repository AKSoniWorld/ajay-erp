import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CustomerAccount, CustomerAccountSchema, CustomerLedger, CustomerLedgerSchema } from '../accounts/account.schema';
import { Customer, CustomerSchema } from '../customers/customer.schema';
import { DairyScheme, DairySchemeSchema } from '../dairy/dairy.schema';
import { KarigarModule } from '../karigar/karigar.module';
import { LoansModule } from '../loans/loans.module';
import { MessagingModule } from '../messaging/messaging.module';
import { OrdersModule } from '../orders/orders.module';
import { Reminder, ReminderSchema } from './reminder.schema';
import { RemindersController } from './reminders.controller';
import { RemindersService } from './reminders.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: Reminder.name, schema: ReminderSchema }, { name: Customer.name, schema: CustomerSchema }, { name: DairyScheme.name, schema: DairySchemeSchema },
    { name: CustomerAccount.name, schema: CustomerAccountSchema }, { name: CustomerLedger.name, schema: CustomerLedgerSchema }]), KarigarModule, LoansModule, MessagingModule, OrdersModule],
  controllers: [RemindersController],
  providers: [RemindersService],
})
export class RemindersModule {}
