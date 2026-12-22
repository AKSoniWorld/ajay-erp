import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { AuthUser } from '@ajay/shared';
import { CurrentUser, RequirePermission, Roles } from '../../common/decorators';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { inr } from '../print/docs';
import { PdfQueryDto } from '../print/dto/print.dto';
import { pdfFile } from '../print/pdf-response';
import { PdfService } from '../print/pdf.service';
import { CreateLoanDto, DefaultLoanDto, LoanListQueryDto, LoanQuoteQueryDto, PayLoanDto } from './dto/loan.dto';
import { LoansService } from './loans.service';

@Controller('loans')
@RequirePermission('loan.manage')
export class LoansController {
  constructor(private svc: LoansService, private pdf: PdfService) {}

  @Get() list(@Query() q: LoanListQueryDto, @CurrentUser() u: AuthUser) { return this.svc.list(q, u); }
  @Post() create(@Body() dto: CreateLoanDto, @CurrentUser() u: AuthUser) { return this.svc.create(dto, u); }
  @Get(':id') one(@Param('id', ParseObjectIdPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.get(id, u); }
  /** What is owed today (or on a date) — nothing is saved. */
  @Get(':id/quote') quote(@Param('id', ParseObjectIdPipe) id: string, @Query() q: LoanQuoteQueryDto, @CurrentUser() u: AuthUser) { return this.svc.quote(id, u, q.asOf); }
  @Post(':id/pay') pay(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: PayLoanDto, @CurrentUser() u: AuthUser) { return this.svc.pay(id, dto, u); }
  @Post(':id/release') release(@Param('id', ParseObjectIdPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.release(id, u); }
  @Post(':id/default') @Roles('ADMIN') markDefault(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: DefaultLoanDto, @CurrentUser() u: AuthUser) { return this.svc.markDefault(id, dto.reason, u); }

  /** The pledge slip: what was pledged, the amount lent, the rate and the maturity date. */
  @Get(':id/receipt/pdf')
  async receipt(@Param('id', ParseObjectIdPipe) id: string, @Query() q: PdfQueryDto, @CurrentUser() u: AuthUser) {
    const { loan, customer, branch } = await this.svc.receiptData(id, u), sym = this.pdf.symbol;
    const rows: [string, string][] = [['Rate of interest', `${loan.ratePctPerMonth}% per month (simple)`], ['Date', loan.startDate], ['Due date', loan.maturityDate], ['Pledged value', inr(loan.totalValuePaise, sym)],
      ...loan.items.map((i: any, n: number): [string, string] => [`Item ${n + 1}`, `${i.description} — ${i.metal === 'GOLD' ? `${i.karat ?? ''}K gold` : 'silver'}, net ${(i.netMg / 1000).toFixed(3)} g, value ${inr(i.valuePaise, sym)}`])];
    const buffer = await this.pdf.render(this.pdf.receiptDoc({ title: 'LOAN AGAINST ORNAMENTS', receiptNo: loan.loanNo, date: loan.createdAt, branch, customer, rows, amountPaise: loan.principalPaise }, q.size ?? branch.receiptPaper));
    return pdfFile(buffer, `${loan.loanNo}.pdf`, !!q.download);
  }
}
