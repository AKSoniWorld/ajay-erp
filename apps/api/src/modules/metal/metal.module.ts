import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BranchesModule } from '../branches/branches.module';
import { CustomersModule } from '../customers/customers.module';
import { ExchangeModule } from '../exchange/exchange.module';
import { NumberingModule } from '../numbering/numbering.module';
import { MetalController } from './metal.controller';
import { MetalAccount, MetalAccountSchema, MetalLedger, MetalLedgerSchema, RawTransfer, RawTransferSchema } from './metal.schema';
import { MetalService } from './metal.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: MetalAccount.name, schema: MetalAccountSchema }, { name: MetalLedger.name, schema: MetalLedgerSchema }, { name: RawTransfer.name, schema: RawTransferSchema }]),
    BranchesModule, CustomersModule, ExchangeModule, NumberingModule],
  controllers: [MetalController],
  providers: [MetalService],
  exports: [MetalService],
})
export class MetalModule {}
