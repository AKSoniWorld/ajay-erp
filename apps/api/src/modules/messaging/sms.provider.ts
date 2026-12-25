import { Logger } from '@nestjs/common';
import { env } from '../../config';

export interface SmsSend { to: string; message: string; templateId?: string }
export interface SmsResult { ok: boolean; ref?: string; error?: string }
export interface SmsProvider { readonly name: string; readonly configured: boolean; send(m: SmsSend): Promise<SmsResult> }

/** Nothing is sent; messages stay queued. This is the safe default until a gateway is configured. */
export class NoProvider implements SmsProvider {
  readonly name = 'NONE'; readonly configured = false;
  async send(): Promise<SmsResult> { return { ok: false, error: 'SMS gateway is not configured' }; }
}

/** Development: writes the message to the log and counts it as sent. */
export class ConsoleProvider implements SmsProvider {
  readonly name = 'CONSOLE'; readonly configured = true;
  private log = new Logger('SMS');
  async send(m: SmsSend): Promise<SmsResult> { this.log.log(`to ${m.to}: ${m.message}`); return { ok: true, ref: 'console' }; }
}

type Fetch = (url: string, init?: any) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;
export interface HttpGatewayConfig { url: string; method: 'GET' | 'POST'; headers?: string; body?: string; contentType: string; sender?: string; successRegex?: string }

/**
 * Works with any gateway that is a plain HTTP call (MSG91, Fast2SMS, Twilio, TextLocal …): the URL, headers and body are templates.
 *   {{to}} {{message}} {{templateId}} {{sender}} are replaced; values are URL-encoded in the URL and JSON-escaped in a JSON body.
 * Success = HTTP 2xx (and, if SMS_SUCCESS_REGEX is set, the response text matches it).
 */
export class HttpGatewayProvider implements SmsProvider {
  readonly name = 'HTTP'; readonly configured: boolean;
  constructor(private cfg: HttpGatewayConfig, private fetchFn: Fetch = (globalThis as any).fetch) { this.configured = !!cfg.url; }

  private fill(tpl: string, v: Record<string, string>, enc: (s: string) => string) { return tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => enc(v[k] ?? '')); }

  async send(m: SmsSend): Promise<SmsResult> {
    const v = { to: m.to, message: m.message, templateId: m.templateId ?? '', sender: this.cfg.sender ?? '' };
    const json = /json/i.test(this.cfg.contentType);
    const url = this.fill(this.cfg.url, v, encodeURIComponent);
    const headers: Record<string, string> = {};
    if (this.cfg.headers) { try { for (const [k, val] of Object.entries(JSON.parse(this.cfg.headers))) headers[k] = this.fill(String(val), v, s => s); } catch { return { ok: false, error: 'SMS_GATEWAY_HEADERS is not valid JSON' }; } }
    let body: string | undefined;
    if (this.cfg.method === 'POST') {
      body = this.fill(this.cfg.body ?? '', v, json ? s => JSON.stringify(s).slice(1, -1) : encodeURIComponent);
      headers['Content-Type'] ??= this.cfg.contentType;
    }
    try {
      const res = await this.fetchFn(url, { method: this.cfg.method, headers, body });
      const text = (await res.text()).slice(0, 300);
      if (!res.ok) return { ok: false, error: `Gateway answered ${res.status}: ${text}` };
      if (this.cfg.successRegex && !new RegExp(this.cfg.successRegex).test(text)) return { ok: false, error: `Gateway did not accept it: ${text}` };
      return { ok: true, ref: text.slice(0, 80) };
    } catch (e: any) { return { ok: false, error: e?.message ?? 'Network error' }; }
  }
}

export function providerFromEnv(): SmsProvider {
  if (env.SMS_PROVIDER === 'CONSOLE') return new ConsoleProvider();
  if (env.SMS_PROVIDER === 'HTTP' && env.SMS_GATEWAY_URL)
    return new HttpGatewayProvider({ url: env.SMS_GATEWAY_URL, method: env.SMS_GATEWAY_METHOD, headers: env.SMS_GATEWAY_HEADERS, body: env.SMS_GATEWAY_BODY,
      contentType: env.SMS_GATEWAY_CONTENT_TYPE, sender: env.SMS_SENDER_ID, successRegex: env.SMS_SUCCESS_REGEX });
  return new NoProvider();
}
