import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BranchesModule } from '../branches/branches.module';
import { CustomersModule } from '../customers/customers.module';
import { DayBookModule } from '../daybook/daybook.module';
import { NumberingModule } from '../numbering/numbering.module';
import { PrintModule } from '../print/print.module';
import { LoansController } from './loans.controller';
import { Loan, LoanSchema, LoanTxn, LoanTxnSchema } from './loan.schema';
import { LoansService } from './loans.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: Loan.name, schema: LoanSchema }, { name: LoanTxn.name, schema: LoanTxnSchema }]), BranchesModule, CustomersModule, DayBookModule, NumberingModule, PrintModule],
  controllers: [LoansController],
  providers: [LoansService],
  exports: [LoansService],
})
export class LoansModule {}
