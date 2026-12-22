import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { AuthUser } from '@ajay/shared';
import { CurrentUser, RequirePermission } from '../../common/decorators';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { HuidListQueryDto, RegisterHuidDto, VoidHuidDto } from './dto/huid.dto';
import { HuidService } from './huid.service';

@Controller('huid')
export class HuidController {
  constructor(private svc: HuidService) {}

  /** Record the HUIDs of pieces in stock (owner/admin). */
  @Post() @RequirePermission('inventory.write')
  register(@Body() dto: RegisterHuidDto, @CurrentUser() u: AuthUser) { return this.svc.register(dto, u); }

  /** HUIDs of a product / branch — billing uses this to offer the HUIDs that are in stock. */
  @Get() @RequirePermission('invoice.create')
  list(@Query() q: HuidListQueryDto, @CurrentUser() u: AuthUser) { return this.svc.list(q, u); }

  @Get('lookup/:huid') @RequirePermission('invoice.create')
  lookup(@Param('huid') huid: string, @CurrentUser() u: AuthUser) { return this.svc.lookup(huid, u); }

  @Post(':id/void') @RequirePermission('inventory.write')
  void(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: VoidHuidDto, @CurrentUser() u: AuthUser) { return this.svc.voidHuid(id, dto.reason, u); }
}
