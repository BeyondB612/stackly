import { describe, expect, it } from 'vitest';
import { formatAccountsJson, formatSecretsEnv } from '@/lib/export-formatter';
import { parseAccountsFile, parseSecretsFile } from '@/lib/import-parser';

describe('formatSecretsEnv', () => {
  it('formats plain and special-character secrets and round-trips through parseSecretsFile', () => {
    const secrets = [
      { name: 'RESEND_API_KEY', value: 're_live_12345' },
      { name: 'MULTILINE_CERT', value: 'line1\nline2 "quoted"' },
      { name: 'HASH_VALUE', value: 'abc # not a comment' },
    ];

    const envText = formatSecretsEnv(secrets);
    expect(envText).toContain('RESEND_API_KEY=re_live_12345\n');

    const parsed = parseSecretsFile(envText, 'secrets.env.txt');
    expect(parsed.errors).toHaveLength(0);
    expect(parsed.items.map((s) => ({ name: s.name, value: s.value }))).toEqual(secrets);
  });
});

describe('formatAccountsJson', () => {
  it('formats accounts with the exact requested schema and round-trips through parseAccountsFile', () => {
    const accounts = [
      {
        name: 'Cloudflare',
        email: 'ops@acme.io',
        password: 'CF_Password_123',
        link: 'https://dash.cloudflare.com',
        description: 'Main DNS',
        projects: ['SaaS Billing'],
        tags: ['dns', 'cdn'],
      },
    ];

    const jsonText = formatAccountsJson(accounts);
    expect(JSON.parse(jsonText)).toEqual(accounts);

    const parsed = parseAccountsFile(jsonText, 'accounts.json');
    expect(parsed.errors).toHaveLength(0);
    expect(parsed.items[0]).toMatchObject({
      name: 'Cloudflare',
      email: 'ops@acme.io',
      password: 'CF_Password_123',
      serviceUrl: 'https://dash.cloudflare.com',
      description: 'Main DNS',
      tags: ['dns', 'cdn'],
    });
  });
});
