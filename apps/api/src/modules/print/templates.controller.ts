import { Body, Controller, Delete, Get, Param, Post, Put, StreamableFile } from '@nestjs/common';
import { AuthUser } from '@ajay/shared';
import { CurrentUser, RequirePermission } from '../../common/decorators';
import { PreviewTemplateDto, SaveTemplateDto } from './dto/template.dto';
import { TemplatesService } from './templates.service';

@Controller('invoice-templates')
@RequirePermission('template.manage')
export class TemplatesController {
  constructor(private svc: TemplatesService) {}

  @Get() list(@CurrentUser() u: AuthUser) { return this.svc.list(u); }

  /** A sample invoice drawn with the template being edited. Nothing is saved. */
  @Post('preview')
  async preview(@Body() dto: PreviewTemplateDto, @CurrentUser() u: AuthUser) {
    return new StreamableFile(await this.svc.preview(dto, u), { type: 'application/pdf', disposition: 'inline; filename="template-preview.pdf"' });
  }

  @Get(':scope') one(@Param('scope') scope: string, @CurrentUser() u: AuthUser) { return this.svc.get(scope, u); }
  @Put(':scope') save(@Param('scope') scope: string, @Body() dto: SaveTemplateDto, @CurrentUser() u: AuthUser) { return this.svc.save(scope, dto.config, u); }
  @Delete(':scope') reset(@Param('scope') scope: string, @CurrentUser() u: AuthUser) { return this.svc.reset(scope, u); }
}
