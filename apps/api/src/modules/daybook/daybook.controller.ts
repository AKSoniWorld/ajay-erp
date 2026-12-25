import { Body, Controller, Get, Param, Post, Put, Query, StreamableFile } from '@nestjs/common';
import { AuthUser } from '@ajay/shared';
import { CurrentUser, RequirePermission, Roles } from '../../common/decorators';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { pdfFile } from '../print/pdf-response';
import { PdfService } from '../print/pdf.service';
import { reportPdfDoc, toCsv } from '../reports/report-formats';
import { Report } from '../reports/report.types';
import { DayBookService } from './daybook.service';
import { CashReportQueryDto, CloseDayDto, CreateCashEntryDto, DayBookQueryDto, SetOpeningDto, VoidCashEntryDto } from './dto/daybook.dto';

// Owners and admins only (these show every customer's and supplier's money). The branch guard keeps an owner to their own branches.
@Controller('daybook')
@Roles('ADMIN', 'OWNER')
export class DayBookController {
  constructor(private svc: DayBookService, private pdf: PdfService) {}

  private async out(r: Report, format: string | undefined, slug: string) {
    const name = `${slug}-${r.period?.from ?? ''}_${r.period?.to ?? ''}`.replace(/[^A-Za-z0-9._-]/g, '_');
    if (format === 'csv') return new StreamableFile(Buffer.from(toCsv(r), 'utf8'), { type: 'text/csv; charset=utf-8', disposition: `attachment; filename="${name}.csv"` });
    if (format === 'pdf') return pdfFile(await this.pdf.render(reportPdfDoc(r, { symbol: this.pdf.symbol, font: this.pdf.font })), `${name}.pdf`, true);
    return r;
  }

  /** Every money movement in the period, in time order. json · csv · pdf. */
  @Get() @RequirePermission('report.view')
  async dayBook(@Query() q: DayBookQueryDto, @CurrentUser() u: AuthUser) { return this.out(await this.svc.dayBook(u, q), q.format, 'day-book'); }

  @Get('cash-report') @RequirePermission('report.view')
  async cash(@Query() q: CashReportQueryDto, @CurrentUser() u: AuthUser) {
    const r = await this.svc.cashReport(u, q.branchId, q.day);
    return q.format ? this.out(this.svc.cashReportAsReport(r), q.format, 'cash-report') : r;
  }

  @Post('close') @RequirePermission('cash.close')
  close(@Body() dto: CloseDayDto, @CurrentUser() u: AuthUser) { return this.svc.closeDay(dto, u); }

  @Get('opening') @RequirePermission('cash.close')
  opening(@Query('branchId', ParseObjectIdPipe) branchId: string, @CurrentUser() u: AuthUser) { return this.svc.getOpening(branchId, u); }
  @Put('opening') @RequirePermission('cash.close')
  setOpening(@Body() dto: SetOpeningDto, @CurrentUser() u: AuthUser) { return this.svc.setOpening(dto, u); }

  @Get('entries') @RequirePermission('cash.entry')
  entries(@Query('branchId') branchId: string | undefined, @Query('day') day: string | undefined, @CurrentUser() u: AuthUser) { return this.svc.listEntries(u, { branchId, day }); }
  @Post('entries') @RequirePermission('cash.entry')
  create(@Body() dto: CreateCashEntryDto, @CurrentUser() u: AuthUser) { return this.svc.createEntry(dto, u); }
  @Post('entries/:id/void') @RequirePermission('cash.entry')
  void(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: VoidCashEntryDto, @CurrentUser() u: AuthUser) { return this.svc.voidEntry(id, dto.reason, u); }
}
