import { Body, Controller, Get, Param, Patch, Post, Put, Req } from '@nestjs/common';
import { AuthUser } from '@ajay/shared';
import { CurrentUser, Roles } from '../../common/decorators';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { BranchesService } from './branches.service';
import { CreateBranchDto, StaffDiscountDto, StandardMakingDto, UpdateBranchDto, UpiDto } from './dto/branch.dto';

// Param is named :branchId so BranchScopeGuard enforces isolation automatically.
@Controller('branches')
export class BranchesController {
  constructor(private svc: BranchesService) {}

  @Post() @Roles('ADMIN')
  create(@Body() dto: CreateBranchDto, @CurrentUser() u: AuthUser) { return this.svc.create(dto, u.id); }

  @Get() list(@CurrentUser() u: AuthUser) { return this.svc.list(u); }

  /** The same staff discount limit for every branch. An owner can still change the one of his own branch afterwards. */
  @Put('staff-discount') @Roles('ADMIN')
  staffDiscountEverywhere(@Body() dto: StaffDiscountDto, @CurrentUser() u: AuthUser) { return this.svc.setStaffDiscount(null, dto, u); }

  /** The same standard making charge for every branch. An owner can still change the one of his own branch afterwards. */
  @Put('standard-making') @Roles('ADMIN')
  standardMakingEverywhere(@Body() dto: StandardMakingDto, @CurrentUser() u: AuthUser) { return this.svc.setStandardMaking(null, dto, u); }

  @Get(':branchId') one(@Param('branchId', ParseObjectIdPipe) id: string) { return this.svc.findOne(id); }

  @Patch(':branchId') @Roles('ADMIN')
  async update(@Param('branchId', ParseObjectIdPipe) id: string, @Body() dto: UpdateBranchDto, @Req() req: any) {
    req.auditBefore = (await this.svc.findOne(id)).toJSON();
    return this.svc.update(id, dto);
  }

  /** Admin for any branch, an owner for his own (BranchScopeGuard). The change is in the audit trail. */
  @Put(':branchId/upi') @Roles('ADMIN', 'OWNER')
  async upi(@Param('branchId', ParseObjectIdPipe) id: string, @Body() dto: UpiDto, @CurrentUser() u: AuthUser, @Req() req: any) {
    req.auditBefore = { upi: (await this.svc.findOne(id)).upi ?? null };
    return this.svc.setUpi(id, dto, u);
  }

  /** Admin for any branch, an owner for his own (BranchScopeGuard). */
  @Put(':branchId/staff-discount') @Roles('ADMIN', 'OWNER')
  async staffDiscount(@Param('branchId', ParseObjectIdPipe) id: string, @Body() dto: StaffDiscountDto, @CurrentUser() u: AuthUser, @Req() req: any) {
    req.auditBefore = { staffDiscount: (await this.svc.findOne(id)).staffDiscount ?? null };
    return this.svc.setStaffDiscount(id, dto, u);
  }

  /** Admin for any branch, an owner for his own (BranchScopeGuard). */
  @Put(':branchId/standard-making') @Roles('ADMIN', 'OWNER')
  async standardMaking(@Param('branchId', ParseObjectIdPipe) id: string, @Body() dto: StandardMakingDto, @CurrentUser() u: AuthUser, @Req() req: any) {
    req.auditBefore = { standardMaking: (await this.svc.findOne(id)).standardMaking ?? null };
    return this.svc.setStandardMaking(id, dto, u);
  }
}
