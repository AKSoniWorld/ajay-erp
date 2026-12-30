import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { AuthUser } from '@ajay/shared';
import { CurrentUser, RequirePermission } from '../../common/decorators';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { photoForPdf } from '../../common/utils/images';
import { ReceiptData, inr } from '../print/docs';
import { PdfQueryDto } from '../print/dto/print.dto';
import { pdfFile } from '../print/pdf-response';
import { PdfService } from '../print/pdf.service';
import { AssignOrderDto, CancelOrderDto, CreateOrderDto, OrderAdvanceDto, OrderListQueryDto, ReadyOrderDto, ReworkOrderDto, UpdateOrderDto } from './dto/order.dto';
import { OrdersService } from './orders.service';

const Id = () => Param('id', ParseObjectIdPipe);

/** Jewellery made for one customer. Its bill is a normal bill (POST /pos/invoices with orderId). */
@Controller('orders')
@RequirePermission('invoice.create')
export class OrdersController {
  constructor(private svc: OrdersService, private pdf: PdfService) {}

  @Get() list(@Query() q: OrderListQueryDto, @CurrentUser() u: AuthUser) { return this.svc.list(q, u); }
  @Post() create(@Body() dto: CreateOrderDto, @CurrentUser() u: AuthUser) { return this.svc.create(dto, u); }
  @Get(':id') one(@Id() id: string, @CurrentUser() u: AuthUser) { return this.svc.get(id, u); }
  @Patch(':id') update(@Id() id: string, @Body() dto: UpdateOrderDto, @CurrentUser() u: AuthUser) { return this.svc.update(id, dto, u); }
  @Post(':id/advance') advance(@Id() id: string, @Body() dto: OrderAdvanceDto, @CurrentUser() u: AuthUser) { return this.svc.addAdvance(id, dto, u); }
  @Post(':id/assign') @RequirePermission('karigar.manage') assign(@Id() id: string, @Body() dto: AssignOrderDto, @CurrentUser() u: AuthUser) { return this.svc.assign(id, dto, u); }
  @Post(':id/ready') ready(@Id() id: string, @Body() dto: ReadyOrderDto, @CurrentUser() u: AuthUser) { return this.svc.ready(id, dto, u); }
  @Post(':id/rework') rework(@Id() id: string, @Body() dto: ReworkOrderDto, @CurrentUser() u: AuthUser) { return this.svc.rework(id, dto, u); }
  @Post(':id/cancel') @RequirePermission('invoice.void') cancel(@Id() id: string, @Body() dto: CancelOrderDto, @CurrentUser() u: AuthUser) { return this.svc.cancel(id, dto, u); }

  /** The customer's copy: what was ordered, the day and the advance. */
  @Get(':id/slip/pdf')
  async slip(@Id() id: string, @Query() q: PdfQueryDto, @CurrentUser() u: AuthUser) { return this.print(await this.svc.slip(id, u, paise => inr(paise, this.pdf.symbol)), q); }
  /** For the karigar: the work and the designs, without price or customer. */
  @Get(':id/karigar-slip/pdf') @RequirePermission('karigar.manage')
  async karigarSlip(@Id() id: string, @Query() q: PdfQueryDto, @CurrentUser() u: AuthUser) { return this.print(await this.svc.karigarSlip(id, u), q); }

  private async print(p: { no: string; branch: any; customer: ReceiptData['customer']; photos: string[]; slip: Omit<ReceiptData, 'branch' | 'customer' | 'images'> }, q: PdfQueryDto) {
    const paper = q.size ?? p.branch.receiptPaper;
    const images = q.photos === '0' || paper === '80MM' ? [] : (await Promise.all(p.photos.map(x => photoForPdf(x)))).filter((x): x is string => !!x);
    const make = (pictures: string[]) => this.pdf.render(this.pdf.receiptDoc({ ...p.slip, branch: p.branch, customer: p.customer, images: pictures }, paper));
    return pdfFile(await make(images).catch(e => { if (!images.length) throw e; return make([]); }), `${p.no}.pdf`, !!q.download);          // a damaged picture must not stop the slip
  }
}
