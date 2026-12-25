import { Controller, Get, Query } from '@nestjs/common';
import { AuthUser } from '@ajay/shared';
import { CurrentUser, RequirePermission } from '../../common/decorators';
import { StockDashboardService, StockSummaryQueryDto } from './stock-dashboard.service';

@Controller('inventory')
export class StockDashboardController {
  constructor(private svc: StockDashboardService) {}

  /** Branch stock dashboard: 22K / 18K / fine gold / silver weights, category-wise pieces and weight, per branch and overall.
   *  Owners get only their own branches; admins get all branches (for comparison). */
  @Get('summary') @RequirePermission('product.read')
  summary(@Query() q: StockSummaryQueryDto, @CurrentUser() u: AuthUser) { return this.svc.summary(q, u); }
}
