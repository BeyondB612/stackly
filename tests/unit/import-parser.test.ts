import { describe, expect, it } from 'vitest';
import { parseAccountsFile, parseSecretsFile } from '@/lib/import-parser';

describe('parseAccountsFile', () => {
  it('parses CSV accounts with quoted fields, URL normalization, and skipped invalid rows', () => {
    const csv = [
      'Name,Email,Password,Link,Environment,Tags,Notes',
      '"Cloudflare, Primary",ops@acme.io,"P@ss""123",dash.cloudflare.com,prod,"dns, cdn","Main account"',
      'Stripe,finance@acme.io,St_9911,https://dashboard.stripe.com,production,billing,',
      'MissingPassword,ops@acme.io,,https://example.com,,,',
    ].join('\r\n');

    const result = parseAccountsFile(csv, 'accounts.csv');
    expect(result.items).toHaveLength(2);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].row).toBe(4);

    expect(result.items[0]).toEqual({
      name: 'Cloudflare, Primary',
      email: 'ops@acme.io',
      password: 'P@ss"123',
      serviceUrl: 'https://dash.cloudflare.com',
      environment: 'prod',
      tags: ['dns', 'cdn'],
      description: 'Main account',
    });
    expect(result.items[1].environment).toBe('prod');
  });

  it('parses JSON array or wrapped accounts object', () => {
    const json = JSON.stringify({
      accounts: [
        {
          title: 'Resend',
          username: 'mailer@acme.io',
          password: 'secret',
          url: 'https://resend.com',
        },
      ],
    });

    const result = parseAccountsFile(json, 'export.json');
    expect(result.errors).toHaveLength(0);
    expect(result.items).toEqual([
      {
        name: 'Resend',
        email: 'mailer@acme.io',
        password: 'secret',
        serviceUrl: 'https://resend.com',
        environment: null,
        tags: [],
        description: '',
      },
    ]);
  });

  it('supports tab/semicolon delimiters and headerless Name, Email, Password, Link rows', () => {
    const tsv = 'Name\tEmail\tPassword\tLink\nCloudflare\tops@acme.io\tcf_pass\thttps://dash.cloudflare.com\n\t\t\t';
    const tsvResult = parseAccountsFile(tsv, 'accounts.tsv');
    expect(tsvResult.errors).toHaveLength(0);
    expect(tsvResult.items).toHaveLength(1);
    expect(tsvResult.items[0]).toMatchObject({
      name: 'Cloudflare',
      email: 'ops@acme.io',
      password: 'cf_pass',
      serviceUrl: 'https://dash.cloudflare.com',
    });

    const headerless = 'Stripe;finance@acme.io;st_pass;https://dashboard.stripe.com';
    const semiResult = parseAccountsFile(headerless, 'accounts.csv');
    expect(semiResult.errors).toHaveLength(0);
    expect(semiResult.items).toHaveLength(1);
    expect(semiResult.items[0]).toMatchObject({
      name: 'Stripe',
      email: 'finance@acme.io',
      password: 'st_pass',
      serviceUrl: 'https://dashboard.stripe.com',
    });
  });
});

describe('parseSecretsFile', () => {
  it('parses .env files with comments, export prefix, and quoted values', () => {
    const env = [
      '# Production secrets',
      'RESEND_API_KEY=re_live_12345',
      'export STRIPE_SECRET="sk_live_abc\\nline2"',
      "SINGLE_QUOTED='val=with=equals'",
      'INLINE_COMMENT=hello # trailing comment',
      'BAD NAME=oops',
    ].join('\n');

    const result = parseSecretsFile(env, '.env.production');
    expect(result.items).toHaveLength(4);
    expect(result.errors).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ name: 'RESEND_API_KEY', value: 're_live_12345' });
    expect(result.items[1]).toMatchObject({ name: 'STRIPE_SECRET', value: 'sk_live_abc\nline2' });
    expect(result.items[2]).toMatchObject({ name: 'SINGLE_QUOTED', value: 'val=with=equals' });
    expect(result.items[3]).toMatchObject({ name: 'INLINE_COMMENT', value: 'hello' });
  });

  it('parses JSON key-value map and CSV with expiration', () => {
    const mapResult = parseSecretsFile(
      JSON.stringify({ API_KEY: 'abc', DB_URL: 'postgres://localhost/db' }),
      'secrets.json',
    );
    expect(mapResult.errors).toHaveLength(0);
    expect(mapResult.items.map((i) => i.name)).toEqual(['API_KEY', 'DB_URL']);

    const csvResult = parseSecretsFile(
      'Name,Value,Expiration\nJWT_SECRET,topsecret,2027-01-15T00:00:00Z\nNO_EXP,val,Never',
      'secrets.csv',
    );
    expect(csvResult.errors).toHaveLength(0);
    expect(csvResult.items[0].expiresAt).toBe('2027-01-15T00:00:00.000Z');
    expect(csvResult.items[1].expiresAt).toBeNull();
  });
});
