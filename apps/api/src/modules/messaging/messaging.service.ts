import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { env } from '../../config';
import { Customer } from '../customers/customer.schema';
import { MessageListQueryDto, MessageSettingsDto } from './dto/message.dto';
import { JobRun, Message, MessageKind, MessageSetting } from './message.schema';
import { SmsProvider } from './sms.provider';

export const SMS_PROVIDER = 'SMS_PROVIDER';
const oid = (s: any) => new Types.ObjectId(String(s));
export const render = (tpl: string, vars: Record<string, string | number | undefined>) => tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => String(vars[k] ?? ''));

/** Default wording. The owner can change it in Settings; with a DLT-registered template the gateway template must match. */
export const DEFAULT_TEMPLATES: Record<MessageKind, string> = {
  BIRTHDAY: 'Dear {{name}}, warm birthday wishes from {{shop}}! Visit us this week for a little surprise.',
  ANNIVERSARY: 'Dear {{name}}, happy anniversary from all of us at {{shop}}! Wishing you many more happy years together.',
  DAIRY_DUE: 'Dear {{name}}, your {{shop}} savings scheme {{schemeNo}} has {{months}} instalment(s) pending ({{amount}}). Please visit us to continue.',
  DUE_PAYMENT: 'Dear {{name}}, {{amount}} is pending at {{shop}}. Kindly pay at your earliest convenience. Thank you.',
  LOAN_DUE: 'Dear {{name}}, your loan {{loanNo}} with {{shop}} has {{amount}} interest due. Please visit us to pay or renew.',
  CUSTOM: '{{body}}',
};
/** Automatic (scheduled) messages that are on by default; reminders to customers about money are sent by the owner on purpose. */
export const DEFAULT_ENABLED: Partial<Record<MessageKind, boolean>> = { BIRTHDAY: true, ANNIVERSARY: true };

/** Today's date in India as YYYY-MM-DD. */
export const istDay = (d = new Date()) => new Date(d.getTime() + 19_800_000).toISOString().slice(0, 10);
/** 10-digit Indian mobile → 91XXXXXXXXXX; anything else is not messaged. */
export const toSmsNumber = (m?: string) => { const d = (m ?? '').replace(/\D/g, ''); return /^[6-9]\d{9}$/.test(d) ? `91${d}` : /^91[6-9]\d{9}$/.test(d) ? d : null; };

@Injectable()
export class MessagingService {
  private log = new Logger('Messaging');
  constructor(
    @InjectModel(Message.name) private msgs: Model<Message>,
    @InjectModel(MessageSetting.name) private settings: Model<MessageSetting>,
    @InjectModel(Customer.name) private customers: Model<Customer>,
    @InjectModel(JobRun.name) private jobs: Model<JobRun>,
    @Inject(SMS_PROVIDER) private provider: SmsProvider,
  ) {}

  status() { return { provider: this.provider.name, configured: this.provider.configured }; }

  async effective() {
    const s = await this.settings.findOne({ key: 'global' }).lean();
    return { enabled: { ...DEFAULT_ENABLED, ...(s?.enabled ?? {}) } as Record<string, boolean>, templates: { ...DEFAULT_TEMPLATES, ...(s?.templates ?? {}) } as Record<MessageKind, string>, templateIds: (s?.templateIds ?? {}) as Record<string, string> };
  }
  async updateSettings(dto: MessageSettingsDto) {
    const $set: Record<string, unknown> = {};
    for (const f of ['enabled', 'templates', 'templateIds'] as const) if (dto[f]) for (const [k, v] of Object.entries(dto[f]!)) $set[`${f}.${k}`] = v;
    await this.settings.updateOne({ key: 'global' }, { $set, $setOnInsert: { key: 'global' } }, { upsert: true });
    return this.effective();
  }

  /** Writes one message to the outbox. Opted-out customers and invalid numbers are recorded as SKIPPED, never sent. */
  async enqueue(i: { kind: MessageKind; customerId?: string; to?: string; branchId?: string; body?: string; vars?: Record<string, string | number | undefined>; dedupeKey?: string; createdBy?: string }) {
    const cust = i.customerId ? await this.customers.findById(i.customerId).lean() : null;
    const eff = await this.effective();
    const body = i.body ?? render(eff.templates[i.kind], { shop: env.SHOP_NAME, name: cust?.name ?? '', ...i.vars });
    const to = toSmsNumber(i.to ?? cust?.mobile);
    const base = { channel: 'SMS' as const, kind: i.kind, customerId: cust?._id, branchId: i.branchId ? oid(i.branchId) : undefined, to: to ?? (i.to ?? cust?.mobile ?? ''), body,
      templateId: eff.templateIds[i.kind], dedupeKey: i.dedupeKey, createdBy: i.createdBy ? oid(i.createdBy) : undefined };
    const skip = cust?.smsOptOut ? 'Customer has opted out of SMS' : !to ? 'Not a valid mobile number' : undefined;
    try { return await this.msgs.create({ ...base, status: skip ? 'SKIPPED' : 'QUEUED', error: skip }); }
    catch (e: any) { if (e?.code === 11000 && i.dedupeKey) { const ex: any = await this.msgs.findOne({ dedupeKey: i.dedupeKey }); ex.duplicate = true; return ex as typeof ex; } throw e; }
  }

  /** Sends queued messages (oldest first). A message is claimed atomically, so two servers never send the same one. */
  async dispatch(limit = 50) {
    let sent = 0, failed = 0;
    if (!this.provider.configured) return { sent, failed, pending: await this.msgs.countDocuments({ status: 'QUEUED' }), note: 'SMS gateway is not configured' };
    const stale = new Date(Date.now() - 10 * 60_000);
    await this.msgs.updateMany({ status: 'SENDING', lockedAt: { $lt: stale } }, { $set: { status: 'QUEUED' } });     // a crashed send is retried
    const seen: Types.ObjectId[] = [];            // a failed message is retried on the NEXT run, not immediately
    for (let n = 0; n < limit; n++) {
      const m = await this.msgs.findOneAndUpdate({ status: 'QUEUED', attempts: { $lt: 3 }, _id: { $nin: seen } }, { $set: { status: 'SENDING', lockedAt: new Date() }, $inc: { attempts: 1 } }, { sort: { createdAt: 1 }, new: true });
      if (!m) break;
      seen.push(m._id);
      const r = await this.provider.send({ to: m.to, message: m.body, templateId: m.templateId });
      if (r.ok) { await this.msgs.updateOne({ _id: m._id }, { $set: { status: 'SENT', sentAt: new Date(), providerRef: r.ref, error: undefined } }); sent++; }
      else { await this.msgs.updateOne({ _id: m._id }, { $set: { status: m.attempts >= 3 ? 'FAILED' : 'QUEUED', error: r.error } }); failed++; if (m.attempts >= 3) this.log.warn(`SMS to ${m.to} failed: ${r.error}`); }
    }
    return { sent, failed, pending: await this.msgs.countDocuments({ status: 'QUEUED' }) };
  }

  async list(q: MessageListQueryDto) {
    const f: Record<string, unknown> = {};
    if (q.status) f.status = q.status; if (q.kind) f.kind = q.kind; if (q.customerId) f.customerId = oid(q.customerId);
    const [items, total] = await Promise.all([this.msgs.find(f).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(), this.msgs.countDocuments(f)]);
    const cs = await this.customers.find({ _id: { $in: [...new Set(items.map(m => String(m.customerId)).filter(x => x !== 'undefined'))].map(oid) } }).select('name').lean();
    const name = new Map(cs.map(c => [String(c._id), c.name]));
    return { items: items.map(m => ({ ...m, customerName: m.customerId ? name.get(String(m.customerId)) : undefined })), total, page: q.page, limit: q.limit };
  }

  // ---------- birthday / anniversary greetings ----------
  /** Customers whose date falls on this day and month (a 29 Feb date is greeted on 28 Feb in non-leap years). */
  async customersWithDateOn(field: 'dob' | 'anniversary', day: string) {
    const mmdd = day.slice(5), year = Number(day.slice(0, 4)), leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    const pats = [`-${mmdd}$`, ...(mmdd === '02-28' && !leap ? ['-02-29$'] : [])];
    return this.customers.find({ $or: pats.map(p => ({ [field]: new RegExp(p) })) }).select('name mobile smsOptOut').lean();
  }

  /** Runs once per day (guarded) and queues one greeting per customer per year. */
  async runDailyJobs(opts: { now?: Date; force?: boolean } = {}) {
    const day = istDay(opts.now), out = { day, birthdays: 0, anniversaries: 0, skipped: false };
    if (!opts.force) {
      try { await this.jobs.create({ job: 'greetings', day }); } catch (e: any) { if (e?.code === 11000) return { ...out, skipped: true }; throw e; }
    }
    const eff = await this.effective();
    for (const [field, kind, key] of [['dob', 'BIRTHDAY', 'birthdays'], ['anniversary', 'ANNIVERSARY', 'anniversaries']] as const) {
      if (!eff.enabled[kind]) continue;
      for (const c of await this.customersWithDateOn(field, day)) {
        const m = await this.enqueue({ kind, customerId: String(c._id), dedupeKey: `${kind}:${c._id}:${day.slice(0, 4)}` });
        if (m.status === 'QUEUED' && !(m as any).duplicate) out[key]++;
      }
    }
    return out;
  }
}
