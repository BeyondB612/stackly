import type { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { getClientIp } from '@/lib/api/guard';
import {
  generateFakePreloginSalt,
  hashAuthSecret,
  verifyAuthSecret,
  verifyAuthSecretConstantTime,
} from '@/lib/auth/password';
import { serviceUrlSchema, tagsSchema } from '@/lib/domain/schemas';

describe('server auth primitives', () => {
  it('hashes and verifies authSecret with scrypt', async () => {
    const hash = await hashAuthSecret('clientDerivedAuthSecretBase64Value==');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(await verifyAuthSecret('clientDerivedAuthSecretBase64Value==', hash)).toBe(true);
    expect(await verifyAuthSecret('wrongSecretValue==', hash)).toBe(false);
    expect(await verifyAuthSecretConstantTime('anySecret==', null)).toBe(false);
    expect(await verifyAuthSecretConstantTime('clientDerivedAuthSecretBase64Value==', hash)).toBe(
      true,
    );
  });

  it('ignores spoofed X-Forwarded-For when TRUSTED_PROXY_HOPS is 0 and selects rightmost untrusted hop when configured', () => {
    const req = {
      headers: new Headers({
        'x-forwarded-for': '1.2.3.4, 198.51.100.7, 10.0.0.1',
        'x-real-ip': '5.6.7.8',
      }),
    } as unknown as NextRequest;

    const prev = process.env.TRUSTED_PROXY_HOPS;
    try {
      delete process.env.TRUSTED_PROXY_HOPS;
      expect(getClientIp(req)).toBe('direct');

      process.env.TRUSTED_PROXY_HOPS = '1';
      expect(getClientIp(req)).toBe('10.0.0.1');

      process.env.TRUSTED_PROXY_HOPS = '2';
      expect(getClientIp(req)).toBe('198.51.100.7');
    } finally {
      if (prev === undefined) delete process.env.TRUSTED_PROXY_HOPS;
      else process.env.TRUSTED_PROXY_HOPS = prev;
    }
  });

  it('produces deterministic anti-enumeration prelogin salts', () => {
    const s1 = generateFakePreloginSalt('Alice@Example.com');
    const s2 = generateFakePreloginSalt('  alice@example.com ');
    const s3 = generateFakePreloginSalt('bob@example.com');
    expect(s1).toBe(s2);
    expect(s1).not.toBe(s3);
  });
});

describe('domain validation schemas', () => {
  it('allows valid http/https service URLs and empty string, rejects javascript: URLs', () => {
    expect(serviceUrlSchema.safeParse('https://dash.cloudflare.com').success).toBe(true);
    expect(serviceUrlSchema.safeParse('http://localhost:8080').success).toBe(true);
    expect(serviceUrlSchema.safeParse('').success).toBe(true);
    expect(serviceUrlSchema.safeParse('javascript:alert(1)').success).toBe(false);
    expect(serviceUrlSchema.safeParse('data:text/html,hi').success).toBe(false);
  });

  it('normalizes and deduplicates tags', () => {
    const result = tagsSchema.parse([' DNS ', 'email', 'dns', 'Billing']);
    expect(result).toEqual(['dns', 'email', 'billing']);
  });
});
