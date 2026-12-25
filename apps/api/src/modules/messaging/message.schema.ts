import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';

export const MESSAGE_KINDS = ['BIRTHDAY', 'ANNIVERSARY', 'DAIRY_DUE', 'DUE_PAYMENT', 'LOAN_DUE', 'CUSTOM'] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

/** Outbox + history of every SMS: queued, sent, failed or skipped (customer opted out / invalid number). */
@Schema({ timestamps: true, versionKey: false })
export class Message {
  @Prop({ required: true, enum: ['SMS'], default: 'SMS' }) channel: 'SMS';
  @Prop({ required: true, enum: MESSAGE_KINDS, index: true }) kind: MessageKind;
  @Prop({ type: Types.ObjectId, index: true }) customerId?: Types.ObjectId;
  @Prop({ type: Types.ObjectId }) branchId?: Types.ObjectId;
  @Prop({ required: true }) to: string;                 // digits with country code, e.g. 919876543210
  @Prop({ required: true }) body: string;
  @Prop() templateId?: string;                          // DLT template id (India), when the gateway needs one
  @Prop({ required: true, enum: ['QUEUED', 'SENDING', 'SENT', 'FAILED', 'SKIPPED'], default: 'QUEUED', index: true }) status: 'QUEUED' | 'SENDING' | 'SENT' | 'FAILED' | 'SKIPPED';
  @Prop({ default: 0 }) attempts: number;
  @Prop() error?: string;
  @Prop() providerRef?: string;
  @Prop() lockedAt?: Date;
  @Prop() sentAt?: Date;
  /** One message per key: the daily job can run twice (or on two servers) and nobody is messaged twice. */
  @Prop({ unique: true, sparse: true }) dedupeKey?: string;
  @Prop({ type: Types.ObjectId }) createdBy?: Types.ObjectId;     // empty = sent by the scheduler
  createdAt: Date;
}
export const MessageSchema = SchemaFactory.createForClass(Message);
MessageSchema.index({ status: 1, createdAt: 1 });

/** One row: which automatic messages are on, the wording, the gateway template ids. */
@Schema({ timestamps: true, versionKey: false })
export class MessageSetting {
  @Prop({ required: true, unique: true, default: 'global' }) key: string;
  @Prop({ type: Object, default: {} }) enabled: Partial<Record<MessageKind, boolean>>;
  @Prop({ type: Object, default: {} }) templates: Partial<Record<MessageKind, string>>;
  @Prop({ type: Object, default: {} }) templateIds: Partial<Record<MessageKind, string>>;
}
export const MessageSettingSchema = SchemaFactory.createForClass(MessageSetting);

/** Once-a-day guard for scheduled jobs (unique per job and day). */
@Schema({ timestamps: true, versionKey: false })
export class JobRun {
  @Prop({ required: true }) job: string;
  @Prop({ required: true }) day: string;   // YYYY-MM-DD (IST)
  @Prop() result?: string;
}
export const JobRunSchema = SchemaFactory.createForClass(JobRun);
JobRunSchema.index({ job: 1, day: 1 }, { unique: true });
