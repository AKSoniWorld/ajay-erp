import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { AuthUser } from '@ajay/shared';
import { CurrentUser, RequirePermission, Roles } from '../../common/decorators';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { ClearBranchRateDto, CurrentRatesQueryDto, RateHistoryQueryDto, SetBranchRateDto, SetRateDto } from './dto/rate.dto';
import { RatesService } from './rates.service';

@Controller('rates')
export class RatesController {
  constructor(private svc: RatesService) {}

  /** Any signed-in user (POS needs it). With ?branchId= it is what that branch really uses (own override, else head office). */
  @Get('current') current(@Query() q: CurrentRatesQueryDto) { return this.svc.current(q.branchId); }

  @Get('history') @Roles('ADMIN', 'OWNER') history(@Query() q: RateHistoryQueryDto) { return this.svc.history(q); }

  /** Admin: head-office rate for every branch without an override. */
  @Post() @RequirePermission('rate.set')
  async set(@Body() dto: SetRateDto, @CurrentUser() u: AuthUser, @Req() req: any) {
    req.auditBefore = await this.svc.latestGlobal(dto.metal, dto.kind, dto.karat); // previous rate goes into the audit trail
    return this.svc.set(dto, u.id);
  }

  /** Admin: head office's rates have not changed since they were last set. */
  @Post('same-today') @HttpCode(200) @RequirePermission('rate.set')
  sameToday(@CurrentUser() u: AuthUser) { return this.svc.sameToday(null, u.id); }

  /** Branch owner / admin: the branch's own rates have not changed (BranchScopeGuard keeps an owner to their own branches). */
  @Post('branch/:branchId/same-today') @HttpCode(200) @RequirePermission('rate.branch.set')
  branchSameToday(@Param('branchId', ParseObjectIdPipe) branchId: string, @CurrentUser() u: AuthUser) { return this.svc.sameToday(branchId, u.id); }

  /** Branch owner / admin: this branch's own selling rate (BranchScopeGuard keeps an owner to their own branches). */
  @Post('branch/:branchId') @RequirePermission('rate.branch.set')
  async setBranch(@Param('branchId', ParseObjectIdPipe) branchId: string, @Body() dto: SetBranchRateDto, @CurrentUser() u: AuthUser, @Req() req: any) {
    req.auditBefore = await this.svc.latest(dto.metal, 'SALE', dto.karat, undefined, undefined, branchId);
    return this.svc.setBranch(branchId, dto, u.id);
  }

  @Post('branch/:branchId/clear') @RequirePermission('rate.branch.set')
  async clearBranch(@Param('branchId', ParseObjectIdPipe) branchId: string, @Body() dto: ClearBranchRateDto, @CurrentUser() u: AuthUser, @Req() req: any) {
    req.auditBefore = await this.svc.latest(dto.metal, 'SALE', dto.karat, undefined, undefined, branchId);
    return this.svc.clearBranch(branchId, dto, u.id);
  }
}
