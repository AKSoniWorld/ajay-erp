import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AccountsModule } from '../accounts/accounts.module';
import { BranchesModule } from '../branches/branches.module';
import { Counter, CounterSchema } from '../catalog/counter.schema';
import { CustomersModule } from '../customers/customers.module';
import { DairyModule } from '../dairy/dairy.module';
import { PrintModule } from '../print/print.module';
import { RatesModule } from '../rates/rates.module';
import { User, UserSchema } from '../users/user.schema';
import { GoldController } from './gold.controller';
import { GoldEntitlement, GoldEntitlementSchema, GoldLedger, GoldLedgerSchema } from './gold.schema';
import { GoldService } from './gold.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: GoldEntitlement.name, schema: GoldEntitlementSchema },
      { name: GoldLedger.name, schema: GoldLedgerSchema },
      { name: Counter.name, schema: CounterSchema },
      { name: User.name, schema: UserSchema },
    ]),
    BranchesModule, CustomersModule, DairyModule, AccountsModule, RatesModule, PrintModule,
  ],
  controllers: [GoldController],
  providers: [GoldService],
  exports: [GoldService],
})
export class GoldModule {}
