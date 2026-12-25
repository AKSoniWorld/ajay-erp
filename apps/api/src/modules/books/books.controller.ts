import { Controller, Get, Query, StreamableFile } from '@nestjs/common';
import { AuthUser } from '@ajay/shared';
import { CurrentUser, RequirePermission, Roles } from '../../common/decorators';
import { pdfFile } from '../print/pdf-response';
import { PdfService } from '../print/pdf.service';
import { reportPdfDoc, toCsv } from '../reports/report-formats';
import { Report } from '../reports/report.types';
import { BooksService } from './books.service';
import { BooksQueryDto } from './dto/books.dto';

@Controller('books')
export class BooksController {
  constructor(private svc: BooksService, private pdf: PdfService) {}

  private async out(r: Report, q: BooksQueryDto, slug: string) {
    const name = `${slug}-${r.period?.from ?? 'today'}_${r.period?.to ?? ''}`.replace(/[^A-Za-z0-9._-]/g, '_');
    if (q.format === 'csv') return new StreamableFile(Buffer.from(toCsv(r), 'utf8'), { type: 'text/csv; charset=utf-8', disposition: `attachment; filename="${name}.csv"` });
    if (q.format === 'pdf') return pdfFile(await this.pdf.render(reportPdfDoc(r, { symbol: this.pdf.symbol, font: this.pdf.font })), `${name}.pdf`, true);
    return r;
  }

  @Get('cash-book') @RequirePermission('report.view') @Roles('ADMIN', 'OWNER')
  async cash(@Query() q: BooksQueryDto, @CurrentUser() u: AuthUser) { return this.out(await this.svc.cashBook(q, u), q, 'cash-book'); }
  @Get('digital-book') @RequirePermission('report.view') @Roles('ADMIN', 'OWNER')
  async digital(@Query() q: BooksQueryDto, @CurrentUser() u: AuthUser) { return this.out(await this.svc.digitalBook(q, u), q, 'upi-card-book'); }
  @Get('gst-summary') @RequirePermission('report.view') @Roles('ADMIN', 'OWNER')
  async gst(@Query() q: BooksQueryDto, @CurrentUser() u: AuthUser) { return this.out(await this.svc.gstSummary(q, u), q, 'gst-summary'); }
  @Get('hsn-summary') @RequirePermission('report.view') @Roles('ADMIN', 'OWNER')
  async hsn(@Query() q: BooksQueryDto, @CurrentUser() u: AuthUser) { return this.out(await this.svc.hsnSummary(q, u), q, 'hsn-summary'); }
  @Get('income-statement') @RequirePermission('report.view') @Roles('ADMIN', 'OWNER')
  async income(@Query() q: BooksQueryDto, @CurrentUser() u: AuthUser) { return this.out(await this.svc.incomeStatement(q, u), q, 'income-spending'); }
  @Get('position') @RequirePermission('report.all') @Roles('ADMIN')
  async position(@Query() q: BooksQueryDto) { return this.out(await this.svc.position(), q, 'balances'); }
}
