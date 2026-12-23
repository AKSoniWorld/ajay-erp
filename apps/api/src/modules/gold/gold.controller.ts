import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { AuthUser, payModeLabel } from '@ajay/shared';
import { PageQueryDto } from '../../common/dto/page-query.dto';
import { CurrentUser, RequirePermission } from '../../common/decorators';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { inr } from '../print/docs';
import { PdfQueryDto } from '../print/dto/print.dto';
import { pdfFile } from '../print/pdf-response';
import { PdfService } from '../print/pdf.service';
import { AdjustGoldDto, DairyConversionDto, GoldListQueryDto, GoldPreviewDto, GoldSummaryQueryDto, LockedAdvanceDto, ReverseGoldDto } from './dto/gold.dto';
import { GoldService } from './gold.service';

@Controller()
export class GoldController {
  constructor(private svc: GoldService, private pdf: PdfService) {}

  /** Shows the rate and the grams BEFORE the owner confirms. No writes. */
  @Post('gold/preview') @RequirePermission('gold.convert')
  preview(@Body() dto: GoldPreviewDto, @CurrentUser() u: AuthUser) { return this.svc.preview(dto, u); }

  /** Dairy rate cut: scheme balance → gold. */
  @Post('gold/dairy-conversions') @RequirePermission('gold.convert')
  convertDairy(@Body() dto: DairyConversionDto, @CurrentUser() u: AuthUser) { return this.svc.convertDairy(dto, u); }

  /** Gold rate-locked advance: money (or ordinary advance) → gold at today's rate. */
  @Post('gold/locked-advances') @RequirePermission('gold.convert')
  lock(@Body() dto: LockedAdvanceDto, @CurrentUser() u: AuthUser) { return this.svc.lockAdvance(dto, u); }

  @Get('gold/entitlements') @RequirePermission('gold.convert')
  list(@Query() q: GoldListQueryDto, @CurrentUser() u: AuthUser) { return this.svc.list(q, u); }

  /** Branch-wise records: issued / used / still owed, per purity. */
  @Get('gold/summary') @RequirePermission('gold.convert')
  summary(@Query() q: GoldSummaryQueryDto, @CurrentUser() u: AuthUser) { return this.svc.summary(q, u); }

  @Get('gold/entitlements/:id') @RequirePermission('gold.convert')
  one(@Param('id', ParseObjectIdPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.get(id, u); }

  @Get('gold/entitlements/:id/receipt/pdf') @RequirePermission('gold.convert')
  async receiptPdf(@Param('id', ParseObjectIdPipe) id: string, @Query() q: PdfQueryDto, @CurrentUser() u: AuthUser) {
    const r = await this.svc.receipt(id, u), sym = this.pdf.symbol;
    const dairy = r.type === 'DAIRY_CONVERSION';
    const rows: [string, string][] = [
      ['Gold purity', `${r.karat} Karat`], ['Locked rate', `${inr(r.ratePerGramPaise, sym)} per gram`], ['Gold credited', `${(r.goldMg / 1000).toFixed(3)} g`],
      ...(dairy ? [['Dairy scheme', r.source.schemeNo ?? ''] as [string, string]] : r.mode ? [['Payment mode', payModeLabel(r.mode)] as [string, string]] : []),
      ...(r.residuePaise ? [['Kept as advance (too small to buy gold)', inr(r.residuePaise, sym)] as [string, string]] : []),
    ];
    const buffer = await this.pdf.render(this.pdf.receiptDoc({ title: dairy ? 'DAIRY GOLD CONVERSION' : 'GOLD RATE-LOCKED ADVANCE', receiptNo: r.receiptNo, date: r.date,
      branch: r.branch, customer: r.customer, rows, amountPaise: r.amountPaise }, q.size ?? r.branch.receiptPaper));
    return pdfFile(buffer, `${r.receiptNo}.pdf`, !!q.download);
  }

  /** Admin only: undo an unused entitlement. */
  @Post('gold/entitlements/:id/reverse') @RequirePermission('gold.reverse')
  reverse(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: ReverseGoldDto, @CurrentUser() u: AuthUser) { return this.svc.reverse(id, dto, u); }

  /** Admin only: correct the gold left in a lot (audited). */
  @Post('gold/entitlements/:id/adjust') @RequirePermission('gold.reverse')
  adjust(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: AdjustGoldDto, @CurrentUser() u: AuthUser) { return this.svc.adjust(id, dto, u); }

  // ---- customer account ----
  @Get('customers/:customerId/gold') @RequirePermission('invoice.create')
  forCustomer(@Param('customerId', ParseObjectIdPipe) id: string) { return this.svc.forCustomer(id); }

  @Get('customers/:customerId/gold/statement') @RequirePermission('invoice.create')
  statement(@Param('customerId', ParseObjectIdPipe) id: string, @Query() q: PageQueryDto) { return this.svc.statement(id, q.page, q.limit); }
}
