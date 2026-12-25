import { beforeAll, describe, expect, it } from '@jest/globals';

let readEnv: (source: Record<string, string | undefined>) => any;
const needed = { MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' };
beforeAll(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', ...needed });
  ({ readEnv } = await import('../src/config'));
});
const errorOf = (extra: Record<string, string | undefined>) => {
  try { readEnv({ ...needed, ...extra }); } catch (e) { return (e as Error).message; }
  return '';
};

describe('settings from .env', () => {
  it('starts with the optional lines left empty, as in .env.prod.example', () => {
    const e = readEnv({ ...needed, ADMIN_MOBILE: '', ADMIN_PASSWORD: '', PUBLIC_WHATSAPP_DEFAULT: '  ', SMS_GATEWAY_URL: '' });
    expect([e.ADMIN_MOBILE, e.ADMIN_PASSWORD, e.PUBLIC_WHATSAPP_DEFAULT, e.SMS_GATEWAY_URL]).toEqual([undefined, undefined, undefined, undefined]);
  });
  it('an empty line gives the default, not 0', () => {
    const e = readEnv({ ...needed, PORT: '', REFRESH_TTL_DAYS: '', LOGIN_RATE_LIMIT: '', LOAN_MAX_LTV_PCT: '', SMS_PROVIDER: '' });
    expect([e.PORT, e.REFRESH_TTL_DAYS, e.LOGIN_RATE_LIMIT, e.LOAN_MAX_LTV_PCT, e.SMS_PROVIDER]).toEqual([3000, 7, 5, 75, 'NONE']);
    expect(readEnv({ ...needed, TRUST_PROXY: '0' }).TRUST_PROXY).toBe(0);
  });
  it('a note behind an empty line is not a value', () => {
    const e = readEnv({ ...needed, PUBLIC_WHATSAPP_DEFAULT: '# e.g. 919876543210 (country code + number)', ADMIN_PASSWORD: '# at least 8 characters; change it after first login' });
    expect([e.PUBLIC_WHATSAPP_DEFAULT, e.ADMIN_PASSWORD]).toEqual([undefined, undefined]);
  });
  it('never takes the note of the sample file as the login secret', () => {
    expect(errorOf({ JWT_ACCESS_SECRET: '# openssl rand -base64 48' })).toContain('JWT_ACCESS_SECRET is empty or missing');
    expect(errorOf({ JWT_ACCESS_SECRET: '' })).toContain('JWT_ACCESS_SECRET is empty or missing');
  });
  it('keeps values that are filled in exactly as they are, also with a # in them', () => {
    const e = readEnv({ ...needed, JWT_ACCESS_SECRET: '#Xy7 long secret # 0123', ADMIN_PASSWORD: 'Gold#2026 ', ADMIN_MOBILE: '9876543210', PUBLIC_WHATSAPP_DEFAULT: '919876543210' });
    expect([e.JWT_ACCESS_SECRET, e.ADMIN_PASSWORD, e.ADMIN_MOBILE, e.PUBLIC_WHATSAPP_DEFAULT]).toEqual(['#Xy7 long secret # 0123', 'Gold#2026 ', '9876543210', '919876543210']);
  });
  it('names every wrong line in plain words, once, without showing the value', () => {
    const t = errorOf({ ADMIN_MOBILE: '919876543210', ADMIN_PASSWORD: 'short7!', PORT: 'abc', SMS_PROVIDER: 'http', LOAN_MAX_LTV_PCT: '500' });
    expect(t).toContain('ADMIN_MOBILE is not right. It has to be a 10-digit mobile number without 0, 91 or spaces');
    expect(t).toContain('PORT is not right. It has to be a number.');
    for (const name of ['ADMIN_PASSWORD', 'SMS_PROVIDER', 'LOAN_MAX_LTV_PCT']) expect(t.split(`- ${name} `).length).toBe(2);
    expect(t).not.toContain('919876543210'); expect(t).not.toContain('short7!');
    expect(t).toContain('docker compose -f docker-compose.prod.yml up -d api');
  });
});
