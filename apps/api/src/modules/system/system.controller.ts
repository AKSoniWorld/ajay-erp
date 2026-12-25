import { Controller, Get } from '@nestjs/common';
import { Roles } from '../../common/decorators';
import { SystemService } from './system.service';

@Controller('system')
@Roles('ADMIN')
export class SystemController {
  constructor(private svc: SystemService) {}

  /** Is the nightly backup working? (the admin sees a warning in the app when it is not) */
  @Get('backup') backup() { return this.svc.backup(); }
}
