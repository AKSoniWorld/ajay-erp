import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { AuthUser } from '@ajay/shared';
import { PageQueryDto } from '../../common/dto/page-query.dto';
import { CurrentUser, RequirePermission, Roles } from '../../common/decorators';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { AdjustMetalDto, DepositMetalDto, RawTransferListQueryDto, TransferRawDto, WithdrawMetalDto } from './dto/metal.dto';
import { MetalService } from './metal.service';

@Controller()
export class MetalController {
  constructor(private svc: MetalService) {}

  @Get('customers/:customerId/metal') @RequirePermission('invoice.create')
  balance(@Param('customerId', ParseObjectIdPipe) id: string) { return this.svc.balance(id); }
  @Get('customers/:customerId/metal/statement') @RequirePermission('invoice.create')
  statement(@Param('customerId', ParseObjectIdPipe) id: string, @Query() q: PageQueryDto) { return this.svc.statement(id, q.page, q.limit); }

  @Post('metal-accounts/deposit') @RequirePermission('metal.manage')
  deposit(@Body() dto: DepositMetalDto, @CurrentUser() u: AuthUser) { return this.svc.deposit(dto, u); }
  @Post('metal-accounts/withdraw') @RequirePermission('metal.manage')
  withdraw(@Body() dto: WithdrawMetalDto, @CurrentUser() u: AuthUser) { return this.svc.withdraw(dto, u); }
  @Post('metal-accounts/adjust') @Roles('ADMIN')
  adjust(@Body() dto: AdjustMetalDto, @CurrentUser() u: AuthUser) { return this.svc.adjust(dto, u); }

  @Post('raw-transfers') @RequirePermission('metal.manage')
  transfer(@Body() dto: TransferRawDto, @CurrentUser() u: AuthUser) { return this.svc.transferRaw(dto, u); }
  @Get('raw-transfers') @RequirePermission('metal.manage')
  transfers(@Query() q: RawTransferListQueryDto, @CurrentUser() u: AuthUser) { return this.svc.listTransfers(q, u); }
}
