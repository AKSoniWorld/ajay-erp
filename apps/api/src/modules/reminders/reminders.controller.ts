import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { AuthUser } from '@ajay/shared';
import { CurrentUser, RequirePermission } from '../../common/decorators';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { CreateReminderDto, ReminderQueryDto, SendReminderDto } from './dto/reminder.dto';
import { RemindersService } from './reminders.service';

@Controller('reminders')
export class RemindersController {
  constructor(private svc: RemindersService) {}

  /** Everything that needs attention in the next N days (birthdays, anniversaries, scheme instalments, dues, loans, karigar jobs, hand-written). */
  @Get() @RequirePermission('invoice.create')
  list(@Query() q: ReminderQueryDto, @CurrentUser() u: AuthUser) { return this.svc.list(u, q); }

  @Post() @RequirePermission('invoice.create')
  create(@Body() dto: CreateReminderDto, @CurrentUser() u: AuthUser) { return this.svc.create(dto, u); }

  @Post(':id/done') @RequirePermission('invoice.create')
  done(@Param('id', ParseObjectIdPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.done(id, u); }

  /** Owner/admin: SMS the customer about one reminder. */
  @Post('send') @RequirePermission('message.send')
  send(@Body() dto: SendReminderDto, @CurrentUser() u: AuthUser) { return this.svc.send(dto, u); }
}
