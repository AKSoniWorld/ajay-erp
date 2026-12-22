import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { env } from '../../config';
import { MessagingService } from './messaging.service';

/** No extra packages: one timer. Every 15 minutes it sends queued SMS; after 09:00 IST it queues today's greetings (once a day). Off in tests. */
@Injectable()
export class MessageScheduler implements OnModuleInit, OnModuleDestroy {
  private log = new Logger('Scheduler');
  private timer?: NodeJS.Timeout;
  constructor(private svc: MessagingService) {}

  onModuleInit() {
    if (env.NODE_ENV === 'test' || env.SCHEDULER_ENABLED === 'false') return;
    this.timer = setInterval(() => void this.tick(), 15 * 60_000); this.timer.unref();
    setTimeout(() => void this.tick(), 30_000).unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async tick(now = new Date()) {
    try {
      const istHour = new Date(now.getTime() + 19_800_000).getUTCHours();
      if (istHour >= 9) { const r = await this.svc.runDailyJobs({ now }); if (!r.skipped && (r.birthdays || r.anniversaries)) this.log.log(`Greetings queued: ${r.birthdays} birthday, ${r.anniversaries} anniversary`); }
      await this.svc.dispatch();
    } catch (e: any) { this.log.error(`Scheduled run failed: ${e?.message}`); }
  }
}
