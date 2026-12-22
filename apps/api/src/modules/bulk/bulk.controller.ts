import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { AuthUser } from '@ajay/shared';
import { CurrentUser, RequirePermission, Roles } from '../../common/decorators';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { AdjustBulkDto, BulkListQueryDto, CloseBulkDto, ConvertBulkDto, CreateBulkDto, UndoConvertDto, VoidBulkDto } from './dto/bulk.dto';
import { BulkService } from './bulk.service';

// BranchScopeGuard already rejects any branchId (query/body) outside the user's branches; the service re-checks by lot.
@Controller('bulk-stock')
export class BulkController {
  constructor(private svc: BulkService) {}

  @Post() @RequirePermission('inventory.write')
  create(@Body() dto: CreateBulkDto, @CurrentUser() u: AuthUser) { return this.svc.create(dto, u); }

  @Get() @RequirePermission('inventory.write')
  list(@Query() q: BulkListQueryDto, @CurrentUser() u: AuthUser) { return this.svc.list(q, u); }

  @Get(':id') @RequirePermission('inventory.write')
  one(@Param('id', ParseObjectIdPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.get(id, u); }

  /** Individual products created / added from this lot: their pieces and weight come out of it, once. */
  @Post(':id/convert') @RequirePermission('inventory.write')
  convert(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: ConvertBulkDto, @CurrentUser() u: AuthUser) { return this.svc.convert(id, dto, u); }

  /** Owner: all pieces are itemised; write off the few milligrams left (reason required). */
  @Post(':id/close') @RequirePermission('inventory.write')
  close(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: CloseBulkDto, @CurrentUser() u: AuthUser) { return this.svc.closeWithVariance(id, dto, u); }

  @Post(':id/void') @Roles('ADMIN')
  void(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: VoidBulkDto, @CurrentUser() u: AuthUser) { return this.svc.voidLot(id, dto, u); }

  @Post(':id/undo') @Roles('ADMIN')
  undo(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: UndoConvertDto, @CurrentUser() u: AuthUser) { return this.svc.undoConvert(id, dto, u); }

  @Post(':id/adjust') @Roles('ADMIN')
  adjust(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: AdjustBulkDto, @CurrentUser() u: AuthUser) { return this.svc.adjust(id, dto, u); }
}
