import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { AuthUser } from '@ajay/shared';
import { CurrentUser, RequirePermission } from '../../common/decorators';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { CreateTransferDto, DispatchDto, TransferQueryDto, TransferReasonDto } from './dto/transfer.dto';
import { TransfersService } from './transfers.service';

const Id = () => Param('id', ParseObjectIdPipe);

@Controller('transfers')
export class TransfersController {
  constructor(private svc: TransfersService) {}

  @Post() @RequirePermission('transfer.create')
  create(@Body() dto: CreateTransferDto, @CurrentUser() u: AuthUser) { return this.svc.create(dto, u); }

  @Get() @RequirePermission('transfer.create')
  list(@Query() q: TransferQueryDto, @CurrentUser() u: AuthUser) { return this.svc.list(q, u); }

  /** Names of all open branches, to choose where the goods go. Before ':id'. */
  @Get('branches') @RequirePermission('transfer.create')
  branches() { return this.svc.branchNames(); }

  @Get(':id') @RequirePermission('transfer.create')
  one(@Id() id: string, @CurrentUser() u: AuthUser) { return this.svc.get(id, u); }

  /** The receiving branch takes the goods. (`receive` is the name it had before.) */
  @Post([':id/accept', ':id/receive']) @HttpCode(200) @RequirePermission('transfer.approve')
  accept(@Id() id: string, @Body() dto: DispatchDto, @CurrentUser() u: AuthUser) { return this.svc.accept(id, dto, u); }

  @Post(':id/reject') @HttpCode(200) @RequirePermission('transfer.approve')
  reject(@Id() id: string, @Body() dto: TransferReasonDto, @CurrentUser() u: AuthUser) { return this.svc.reject(id, dto.reason, u); }

  /** The sending branch takes the goods back. */
  @Post(':id/cancel') @HttpCode(200) @RequirePermission('transfer.create')
  cancel(@Id() id: string, @Body() dto: TransferReasonDto, @CurrentUser() u: AuthUser) { return this.svc.cancel(id, dto.reason, u); }

  /** Only for transfers from before, which were not sent yet. */
  @Post(':id/dispatch') @HttpCode(200) @RequirePermission('transfer.create')
  dispatch(@Id() id: string, @Body() dto: DispatchDto, @CurrentUser() u: AuthUser) { return this.svc.dispatch(id, dto, u); }
}
