import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { LoyaltyController } from './loyalty.controller';
import { LoyaltyAccount, LoyaltyAccountSchema, LoyaltyConfig, LoyaltyConfigSchema, LoyaltyLedger, LoyaltyLedgerSchema } from './loyalty.schema';
import { LoyaltyService } from './loyalty.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: LoyaltyAccount.name, schema: LoyaltyAccountSchema }, { name: LoyaltyLedger.name, schema: LoyaltyLedgerSchema }, { name: LoyaltyConfig.name, schema: LoyaltyConfigSchema }])],
  controllers: [LoyaltyController],
  providers: [LoyaltyService],
  exports: [LoyaltyService],
})
export class LoyaltyModule {}
