import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BranchesModule } from '../branches/branches.module';
import { BulkModule } from '../bulk/bulk.module';
import { DayBookModule } from '../daybook/daybook.module';
import { ExchangeModule } from '../exchange/exchange.module';
import { NumberingModule } from '../numbering/numbering.module';
import { KarigarController } from './karigar.controller';
import { Karigar, KarigarJob, KarigarJobSchema, KarigarLedger, KarigarLedgerSchema, KarigarSchema, KarigarStock, KarigarStockSchema } from './karigar.schema';
import { KarigarService } from './karigar.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: Karigar.name, schema: KarigarSchema }, { name: KarigarJob.name, schema: KarigarJobSchema }, { name: KarigarLedger.name, schema: KarigarLedgerSchema }, { name: KarigarStock.name, schema: KarigarStockSchema }]),
    BranchesModule, BulkModule, DayBookModule, ExchangeModule, NumberingModule],
  controllers: [KarigarController],
  providers: [KarigarService],
  exports: [KarigarService],
})
export class KarigarModule {}
