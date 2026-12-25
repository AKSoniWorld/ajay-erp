import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { AuthUser } from '@ajay/shared';
import { CurrentUser, RequirePermission, Roles } from '../../common/decorators';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { CreateJobDto, CreateKarigarDto, IssueMetalDto, JobListQueryDto, KarigarListQueryDto, KarigarStockQueryDto, PayKarigarDto, ReceiveGoodsDto, ReturnMetalDto, UpdateKarigarDto } from './dto/karigar.dto';
import { KarigarService } from './karigar.service';

@Controller()
@RequirePermission('karigar.manage')
export class KarigarController {
  constructor(private svc: KarigarService) {}

  @Get('karigars') list(@Query() q: KarigarListQueryDto) { return this.svc.list(q); }
  @Post('karigars') create(@Body() dto: CreateKarigarDto, @CurrentUser() u: AuthUser) { return this.svc.create(dto, u); }
  @Get('karigars/:id') one(@Param('id', ParseObjectIdPipe) id: string) { return this.svc.get(id); }
  @Patch('karigars/:id') update(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: UpdateKarigarDto) { return this.svc.update(id, dto); }
  @Post('karigars/:id/pay') pay(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: PayKarigarDto, @CurrentUser() u: AuthUser) { return this.svc.pay(id, dto, u); }

  /** Metal held by karigars — their own stock, separate from the shop's. */
  @Get('karigar-stock') stock(@Query() q: KarigarStockQueryDto, @CurrentUser() u: AuthUser) { return this.svc.stock(q, u); }
  @Post('karigar-stock/rebuild') @Roles('ADMIN') rebuild() { return this.svc.rebuildStock(); }

  @Get('karigar-jobs') jobs(@Query() q: JobListQueryDto, @CurrentUser() u: AuthUser) { return this.svc.listJobs(q, u); }
  @Post('karigar-jobs') createJob(@Body() dto: CreateJobDto, @CurrentUser() u: AuthUser) { return this.svc.createJob(dto, u); }
  @Get('karigar-jobs/:id') job(@Param('id', ParseObjectIdPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.getJob(id, u); }
  @Post('karigar-jobs/:id/issue') issue(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: IssueMetalDto, @CurrentUser() u: AuthUser) { return this.svc.issue(id, dto, u); }
  @Post('karigar-jobs/:id/receive') receive(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: ReceiveGoodsDto, @CurrentUser() u: AuthUser) { return this.svc.receive(id, dto, u); }
  @Post('karigar-jobs/:id/return') ret(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: ReturnMetalDto, @CurrentUser() u: AuthUser) { return this.svc.returnMetal(id, dto, u); }
  @Post('karigar-jobs/:id/close') close(@Param('id', ParseObjectIdPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.closeJob(id, u); }
}
