import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { AuthUser } from '@ajay/shared';
import { CurrentUser, RequirePermission } from '../../common/decorators';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { BuildJewelleryDto, CreateStoneDto, DiamondSummaryQueryDto, DismantleDto, JewelleryListQueryDto, StoneListQueryDto, UpdateStonePriceDto, VoidStoneDto } from './dto/diamond.dto';
import { DiamondService } from './diamond.service';

@Controller('diamonds')
@RequirePermission('diamond.manage')
export class DiamondController {
  constructor(private svc: DiamondService) {}

  @Post('stones') addStones(@Body() dto: CreateStoneDto, @CurrentUser() u: AuthUser) { return this.svc.createStones(dto, u); }
  @Get('stones') stones(@Query() q: StoneListQueryDto, @CurrentUser() u: AuthUser) { return this.svc.listStones(q, u); }
  @Get('stones/:id') stone(@Param('id', ParseObjectIdPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.getStone(id, u); }
  @Patch('stones/:id/price') price(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: UpdateStonePriceDto, @CurrentUser() u: AuthUser) { return this.svc.updatePrice(id, dto.pricePaise, u); }
  @Post('stones/:id/void') voidStone(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: VoidStoneDto, @CurrentUser() u: AuthUser) { return this.svc.voidStone(id, dto.reason, u); }

  /** Set stones into a new jewellery piece: makes the product, its stock and marks the stones. */
  @Post('jewellery') build(@Body() dto: BuildJewelleryDto, @CurrentUser() u: AuthUser) { return this.svc.build(dto, u); }
  @Get('jewellery') jewellery(@Query() q: JewelleryListQueryDto, @CurrentUser() u: AuthUser) { return this.svc.listJewellery(q, u); }
  @Post('jewellery/:productId/dismantle') dismantle(@Param('productId', ParseObjectIdPipe) id: string, @Body() dto: DismantleDto, @CurrentUser() u: AuthUser) { return this.svc.dismantle(id, dto.reason, u); }

  @Get('summary') summary(@Query() q: DiamondSummaryQueryDto, @CurrentUser() u: AuthUser) { return this.svc.summary(q, u); }
}
