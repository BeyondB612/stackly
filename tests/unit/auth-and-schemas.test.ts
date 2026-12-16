import { describe, expect, it } from 'vitest';
import {
  generateFakePreloginSalt,
  hashAuthSecret,
  verifyAuthSecret,
} from '@/lib/auth/password';
import { serviceUrlSchema, tagsSchema } from '@/lib/domain/schemas';

describe('server auth primitives', () => {
  it('hashes and verifies authSecret with scrypt', async () => {
    const hash = await hashAuthSecret('clientDerivedAuthSecretBase64Value==');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(await verifyAuthSecret('clientDerivedAuthSecretBase64Value==', hash)).toBe(true);
    expect(await verifyAuthSecret('wrongSecretValue==', hash)).toBe(false);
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
