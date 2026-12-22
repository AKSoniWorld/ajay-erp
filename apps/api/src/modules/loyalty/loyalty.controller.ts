import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { AuthUser } from '@ajay/shared';
import { PageQueryDto } from '../../common/dto/page-query.dto';
import { CurrentUser, RequirePermission } from '../../common/decorators';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { AdjustPointsDto, LoyaltyConfigDto } from './dto/loyalty.dto';
import { LoyaltyService } from './loyalty.service';

@Controller()
export class LoyaltyController {
  constructor(private svc: LoyaltyService) {}

  @Get('customers/:customerId/loyalty') @RequirePermission('invoice.create')
  balance(@Param('customerId', ParseObjectIdPipe) id: string) { return this.svc.balance(id); }

  @Get('customers/:customerId/loyalty/statement') @RequirePermission('invoice.create')
  statement(@Param('customerId', ParseObjectIdPipe) id: string, @Query() q: PageQueryDto) { return this.svc.statement(id, q.page, q.limit); }

  @Get('loyalty/rules') @RequirePermission('invoice.create')
  rules() { return this.svc.rules(); }

  /** Admin only: how many points a bill earns and what a point is worth. */
  @Put('loyalty/rules') @RequirePermission('loyalty.adjust')
  update(@Body() dto: LoyaltyConfigDto) { return this.svc.updateRules(dto); }

  /** Admin only: give or take away points (audited, reason required). */
  @Post('loyalty/adjust') @RequirePermission('loyalty.adjust')
  adjust(@Body() dto: AdjustPointsDto, @CurrentUser() u: AuthUser) { return this.svc.adjust(dto, u); }
}
