import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  MONGO_URI: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(16),
  ACCESS_TTL: z.string().default('15m'),
  REFRESH_TTL_DAYS: z.coerce.number().default(7),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  LOGIN_RATE_LIMIT: z.coerce.number().default(5),
  TRUST_PROXY: z.coerce.number().int().min(0).default(1), // web proxies in front of the API (Caddy or the hosting's own = 1; 0 when phones reach it directly)
  UPLOAD_DIR: z.string().default('./uploads'),
  PUBLIC_WHATSAPP_DEFAULT: z.string().regex(/^\d{10,15}$/).optional(), // e.g. 919876543210 — used when a branch has no WhatsApp number
  SEED_DEMO: z.string().optional(),
  PDF_FONT_DIR: z.string().default('/usr/share/fonts/truetype/noto'), // needs NotoSans-Regular.ttf + NotoSans-Bold.ttf for the ₹ sign
  ADMIN_NAME: z.string().default('Admin'),
  ADMIN_MOBILE: z.string().regex(/^[6-9]\d{9}$/).optional(),
  ADMIN_PASSWORD: z.string().min(8).optional(),
  LOAN_MAX_LTV_PCT: z.coerce.number().min(1).max(100).default(75),           // a loan may be at most this % of the pledged items' appraised value
  LOAN_CASH_LIMIT_PAISE: z.coerce.number().int().default(2_000_000),         // cash loans at or above this need an explicit acknowledgement (₹20,000)
  BACKUP_DIR: z.string().default('./backups'),                               // where docker/backup.sh writes status.json (read-only for the API)
  BACKUP_STALE_HOURS: z.coerce.number().default(36),                         // warn the admin when the last good backup is older than this
  SHOP_NAME: z.string().default('Ajay Jewellers'),                          // used in customer messages
  SCHEDULER_ENABLED: z.enum(['true', 'false']).default('true'),             // daily greetings / message queue (never runs when NODE_ENV=test)
  // ---- SMS gateway. NONE = messages are queued and listed but nothing is sent. CONSOLE = log only (development). HTTP = any gateway that takes an HTTP call. ----
  SMS_PROVIDER: z.enum(['NONE', 'CONSOLE', 'HTTP']).default('NONE'),
  SMS_GATEWAY_URL: z.string().optional(),                                   // placeholders: {{to}} {{message}} {{templateId}} {{sender}}
  SMS_GATEWAY_METHOD: z.enum(['GET', 'POST']).default('POST'),
  SMS_GATEWAY_HEADERS: z.string().optional(),                               // JSON object, placeholders allowed, e.g. {"authkey":"…"}
  SMS_GATEWAY_BODY: z.string().optional(),                                  // POST body with placeholders
  SMS_GATEWAY_CONTENT_TYPE: z.string().default('application/json'),
  SMS_SENDER_ID: z.string().optional(),
  SMS_SUCCESS_REGEX: z.string().optional(),                                 // response text must match this to count as sent (default: HTTP 2xx)
});
export const env = schema.parse(process.env);
