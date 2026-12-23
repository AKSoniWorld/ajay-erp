import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { AuthUser } from '@ajay/shared';
import { CurrentUser, RequirePermission, Roles } from '../../common/decorators';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { photoForPdf } from '../../common/utils/images';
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

  /** The pledge slip: what was pledged, the amount lent, the interest and the due date. */
  @Get(':id/receipt/pdf')
  async receipt(@Param('id', ParseObjectIdPipe) id: string, @Query() q: PdfQueryDto, @CurrentUser() u: AuthUser) {
    const { loan, customer, branch, photos, slip } = await this.svc.pledgeSlip(id, u, this.money), paper = q.size ?? branch.receiptPaper;
    const images = q.photos === '0' || paper === '80MM' ? [] : (await Promise.all(photos.map(p => photoForPdf(p)))).filter((x): x is string => !!x);
    const print = (pictures: string[]) => this.pdf.render(this.pdf.receiptDoc({ ...slip, branch, customer, images: pictures }, paper));
    const buffer = await print(images).catch(e => { if (!images.length) throw e; return print([]); });          // a damaged picture must not stop the slip
    return pdfFile(buffer, `${loan.loanNo}.pdf`, !!q.download);
  }

  /** The slip for one collection, to print or to send to the customer. */
  @Get(':id/payments/:voucherNo/pdf')
  async paymentReceipt(@Param('id', ParseObjectIdPipe) id: string, @Param('voucherNo') voucherNo: string, @Query() q: PdfQueryDto, @CurrentUser() u: AuthUser) {
    const { customer, branch, slip } = await this.svc.paymentSlip(id, voucherNo, u, this.money);
    return pdfFile(await this.pdf.render(this.pdf.receiptDoc({ ...slip, branch, customer }, q.size ?? branch.receiptPaper)), `${voucherNo}.pdf`, !!q.download);
  }

  private money = (paise: number) => inr(paise, this.pdf.symbol);
}
