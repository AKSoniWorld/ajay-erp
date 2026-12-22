import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Customer, CustomerSchema } from '../customers/customer.schema';
import { JobRun, JobRunSchema, Message, MessageSchema, MessageSetting, MessageSettingSchema } from './message.schema';
import { MessageScheduler } from './messaging.scheduler';
import { MessagingController } from './messaging.controller';
import { MessagingService, SMS_PROVIDER } from './messaging.service';
import { providerFromEnv } from './sms.provider';

@Module({
  imports: [MongooseModule.forFeature([
    { name: Message.name, schema: MessageSchema }, { name: MessageSetting.name, schema: MessageSettingSchema },
    { name: JobRun.name, schema: JobRunSchema }, { name: Customer.name, schema: CustomerSchema }])],
  controllers: [MessagingController],
  providers: [MessagingService, MessageScheduler, { provide: SMS_PROVIDER, useFactory: providerFromEnv }],
  exports: [MessagingService],
})
export class MessagingModule {}
