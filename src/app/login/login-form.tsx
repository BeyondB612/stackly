'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Github, KeyRound, Layers, Lock, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ThemeToggle } from '@/components/theme-toggle';
import { useVault } from '@/components/vault/vault-context';
import { apiFetch } from '@/lib/api/client';
import { deriveKeysFromPassphrase, unwrapVaultKey, type VaultParams } from '@/lib/crypto/vault';
import type { PublicUser } from '@/lib/storage/types';

export function LoginForm() {
  const router = useRouter();
  const { setSessionData } = useVault();

  const [email, setEmail] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const normalizedEmail = email.trim().toLowerCase();
      const prelogin = await apiFetch<{ kdfSalt: string; kdfIterations: number }>(
        '/api/auth/prelogin',
        {
          method: 'POST',
          body: JSON.stringify({ email: normalizedEmail }),
        },
      );

      const { authSecret, kek } = await deriveKeysFromPassphrase(
        passphrase,
        prelogin.kdfSalt,
        prelogin.kdfIterations,
      );

      const res = await apiFetch<{ user: PublicUser; vault: VaultParams }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: normalizedEmail, authSecret }),
      });

      const vaultKey = await unwrapVaultKey(
        kek,
        res.vault.encryptedVaultKey,
        res.vault.vaultKeyIv,
        false,
      );

      setSessionData(res.user, res.vault, vaultKey);
      router.push('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen bg-canvas text-fg">
      <div className="absolute right-4 top-4 z-10">
        <ThemeToggle />
      </div>

      {/* Left editorial / security proof panel */}
      <div className="relative hidden w-1/2 flex-col justify-between overflow-hidden border-r border-hairline bg-surface p-12 lg:flex">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-24 -top-24 h-96 w-96 rounded-full bg-brand-tint/12 blur-3xl"
        />
        <div className="relative flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-brand-solid text-white">
            <Layers className="h-4 w-4" strokeWidth={1.75} />
          </div>
          <span className="text-sm font-semibold tracking-tight text-fg-bright">Stackly</span>
          <span className="rounded border border-hairline-strong bg-raised px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
            vault
          </span>
          <a
            href="https://github.com/BeyondB612/stackly"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Stackly on GitHub (opens in a new tab)"
            title="Stackly on GitHub"
            className="ml-1 inline-flex h-7 w-7 items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-raised hover:text-fg-bright focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
          >
            <Github className="h-4 w-4" strokeWidth={1.5} />
          </a>
          <a
            href="https://x.com/danni8c"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="X account (opens in a new tab)"
            title="X account"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md font-semibold text-fg-muted transition-colors hover:bg-raised hover:text-fg-bright focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
          >
            X
          </a>
        </div>

        <div className="relative max-w-md space-y-6">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight text-fg-bright">
            Every dev resource account, grouped by project and locked zero-knowledge.
          </h1>
          <p className="text-sm leading-relaxed text-fg-muted">
            Track Resend, Cloudflare, Stripe, Neon, and internal accounts in a compact workbench.
            Passwords are encrypted in your browser before they ever touch the server.
          </p>

          <div className="space-y-3 pt-2">
            <div className="flex items-start gap-3 rounded-lg border border-hairline bg-raised p-3.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand" strokeWidth={1.5} />
              <div>
                <p className="text-xs font-medium text-fg-bright">Client-side AES-256-GCM</p>
                <p className="text-xs text-fg-muted">
                  Your master passphrase never leaves your browser. Even full server access only sees ciphertext.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 rounded-lg border border-hairline bg-raised p-3.5">
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-success" strokeWidth={1.5} />
              <div>
                <p className="text-xs font-medium text-fg-bright">Click-to-decrypt with auto-mask</p>
                <p className="text-xs text-fg-muted">
                  Secrets stay masked in list views and auto-hide 30 seconds after you reveal them.
                </p>
              </div>
            </div>
          </div>
        </div>

        <p className="relative font-mono text-[11px] text-fg-subtle">
          PBKDF2-SHA256 (600k) · HKDF · Non-extractable WebCrypto DEK
        </p>
      </div>

      {/* Right centered login card */}
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-sm rounded-xl border border-hairline-strong bg-raised p-6 shadow-xl">
          <div className="mb-6 space-y-1.5">
            <div className="mb-3 flex items-center gap-2 lg:hidden">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-brand-solid text-white">
                <Layers className="h-3.5 w-3.5" strokeWidth={1.75} />
              </div>
              <span className="text-sm font-semibold text-fg-bright">Stackly</span>
              <a
                href="https://github.com/BeyondB612/stackly"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Stackly on GitHub (opens in a new tab)"
                title="Stackly on GitHub"
                className="ml-auto inline-flex h-7 w-7 items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-surface hover:text-fg-bright focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
              >
                <Github className="h-4 w-4" strokeWidth={1.5} />
              </a>
              <a
                href="https://x.com/danni8c"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="X account (opens in a new tab)"
                title="X account"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md font-semibold text-fg-muted transition-colors hover:bg-surface hover:text-fg-bright focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
              >
                X
              </a>
            </div>
            <h2 className="text-lg font-semibold tracking-tight text-fg-bright">
              Unlock your workbench
            </h2>
            <p className="text-xs text-fg-muted">
              Sign in with your email and master passphrase.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="email" className="block text-xs font-medium text-fg-secondary">
                Email
              </label>
              <Input
                id="email"
                type="email"
                required
                autoComplete="email"
                placeholder="you@domain.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-9 font-mono text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="passphrase" className="block text-xs font-medium text-fg-secondary">
                Master Passphrase
              </label>
              <Input
                id="passphrase"
                type="password"
                required
                autoComplete="current-password"
                placeholder="Enter your master passphrase"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                className="h-9 font-mono text-xs"
              />
            </div>

            {error && (
              <div className="rounded-md border border-danger-tint/30 bg-danger-tint/10 px-3 py-2 text-xs text-danger">
                {error}
              </div>
            )}

            <Button type="submit" variant="primary" size="lg" className="w-full" disabled={loading}>
              <Lock className="h-3.5 w-3.5" strokeWidth={1.5} />
              {loading ? 'Deriving keys & unlocking...' : 'Sign in & Unlock Vault'}
              {!loading && <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />}
            </Button>
          </form>

          <div className="mt-5 space-y-2 text-center text-xs text-fg-muted">
            <p>
              <Link href="/recover" className="font-medium text-fg-secondary hover:text-brand hover:underline">
                Forgot master passphrase? Recover with Recovery Code
              </Link>
            </p>
            <p>
              New to Stackly?{' '}
              <Link href="/signup" className="font-medium text-brand hover:underline">
                Create a vault
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
