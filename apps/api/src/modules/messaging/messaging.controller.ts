import { BadRequestException, Body, Controller, Get, HttpCode, Post, Put, Query } from '@nestjs/common';
import { AuthUser } from '@ajay/shared';
import { CurrentUser, RequirePermission } from '../../common/decorators';
import { MessageListQueryDto, MessageSettingsDto, SendMessageDto } from './dto/message.dto';
import { MessagingService } from './messaging.service';

@Controller('messages')
export class MessagingController {
  constructor(private svc: MessagingService) {}

  /** Which gateway is configured (NONE = messages are queued only). */
  @Get('status') @RequirePermission('message.send')
  status() { return this.svc.status(); }

  @Get() @RequirePermission('message.send')
  list(@Query() q: MessageListQueryDto) { return this.svc.list(q); }

  /** One custom SMS to a customer. Sent right away when a gateway is configured. */
  @Post('send') @RequirePermission('message.send')
  async send(@Body() dto: SendMessageDto, @CurrentUser() u: AuthUser) {
    if (!dto.body.trim()) throw new BadRequestException('Message is empty');
    const m = await this.svc.enqueue({ kind: 'CUSTOM', customerId: dto.customerId, branchId: dto.branchId, body: dto.body.trim(), createdBy: u.id });
    await this.svc.dispatch(5);
    return m;
  }

  /** Send everything that is waiting. */
  @Post('dispatch') @HttpCode(200) @RequirePermission('message.send')
  dispatch() { return this.svc.dispatch(); }

  /** Queue today's birthday / anniversary greetings now (nobody is messaged twice in a year). */
  @Post('greetings/run') @HttpCode(200) @RequirePermission('message.send')
  async greetings() { const r = await this.svc.runDailyJobs({ force: true }); await this.svc.dispatch(); return r; }

  @Get('settings') @RequirePermission('message.send')
  settings() { return this.svc.effective(); }

  @Put('settings') @RequirePermission('message.configure')
  update(@Body() dto: MessageSettingsDto) { return this.svc.updateSettings(dto); }
}
