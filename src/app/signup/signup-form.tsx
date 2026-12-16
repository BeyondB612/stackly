'use client';

import { useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  Download,
  Layers,
  LifeBuoy,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ThemeToggle } from '@/components/theme-toggle';
import { useVault } from '@/components/vault/vault-context';
import { apiFetch } from '@/lib/api/client';
import { createNewVaultBundle, type VaultParams } from '@/lib/crypto/vault';
import { downloadEmergencyKitPdf } from '@/lib/crypto/emergency-kit-pdf';
import type { PublicUser } from '@/lib/storage/types';
import { cn } from '@/lib/utils';

function scorePassphrase(value: string): { score: number; label: string; color: string } {
  if (!value) return { score: 0, label: 'Enter at least 12 characters', color: 'bg-fill-strong' };
  let score = 0;
  if (value.length >= 12) score += 1;
  if (value.length >= 16) score += 1;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1;
  if (/\d/.test(value) || /[^A-Za-z0-9]/.test(value)) score += 1;

  if (score <= 1) return { score: 1, label: 'Weak — make it longer', color: 'bg-danger-solid' };
  if (score === 2) return { score: 2, label: 'Fair — add more words or symbols', color: 'bg-warning-solid' };
  if (score === 3) return { score: 3, label: 'Good passphrase', color: 'bg-brand-solid' };
  return { score: 4, label: 'Strong passphrase', color: 'bg-success-solid' };
}

export function SignupForm() {
  const router = useRouter();
  const { setSessionData } = useVault();

  const [email, setEmail] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [showInvite, setShowInvite] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Post-signup 1Password-style Emergency Kit step
  const [emergencyKit, setEmergencyKit] = useState<{
    email: string;
    recoveryCode: string;
    createdAt: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [savedConfirmed, setSavedConfirmed] = useState(false);

  const strength = useMemo(() => scorePassphrase(passphrase), [passphrase]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (passphrase.length < 12) {
      setError('Master passphrase must be at least 12 characters for offline brute-force safety.');
      return;
    }

    setLoading(true);
    try {
      const bundle = await createNewVaultBundle(passphrase);
      const normalizedEmail = email.trim().toLowerCase();

      const res = await apiFetch<{ user: PublicUser; vault: VaultParams }>('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify({
          email: normalizedEmail,
          authSecret: bundle.authSecret,
          kdfSalt: bundle.kdfSalt,
          kdfIterations: bundle.kdfIterations,
          encryptedVaultKey: bundle.encryptedVaultKey,
          vaultKeyIv: bundle.vaultKeyIv,
          recoveryAuthSecret: bundle.recoveryAuthSecret,
          recoverySalt: bundle.recoverySalt,
          recoveryEncryptedVaultKey: bundle.recoveryEncryptedVaultKey,
          recoveryVaultKeyIv: bundle.recoveryVaultKeyIv,
          ...(inviteCode.trim() ? { inviteCode: inviteCode.trim() } : {}),
        }),
      });

      setSessionData(res.user, res.vault, bundle.vaultKey);
      setEmergencyKit({
        email: res.user.email,
        recoveryCode: bundle.recoveryCode,
        createdAt: res.user.recoveryCreatedAt ?? new Date().toISOString(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create account';
      if (msg.toLowerCase().includes('invite')) {
        setShowInvite(true);
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  async function handleCopyRecoveryCode() {
    if (!emergencyKit) return;
    await navigator.clipboard.writeText(emergencyKit.recoveryCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  }

  function handleDownloadKitPdf() {
    if (!emergencyKit) return;
    downloadEmergencyKitPdf({
      email: emergencyKit.email,
      recoveryCode: emergencyKit.recoveryCode,
      serverUrl: window.location.origin,
      createdAt: emergencyKit.createdAt,
    });
  }

  return (
    <div className="relative flex min-h-screen bg-canvas text-fg">
      <div className="absolute right-4 top-4 z-10">
        <ThemeToggle />
      </div>

      {/* Left panel */}
      <div className="relative hidden w-1/2 flex-col justify-between overflow-hidden border-r border-hairline bg-surface p-12 lg:flex">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -right-24 h-96 w-96 rounded-full bg-brand-tint/12 blur-3xl"
        />
        <div className="relative flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-brand-solid text-white">
            <Layers className="h-4 w-4" strokeWidth={1.75} />
          </div>
          <span className="text-sm font-semibold tracking-tight text-fg-bright">Stackly</span>
        </div>

        <div className="relative max-w-md space-y-5">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight text-fg-bright">
            Create your zero-knowledge developer vault.
          </h1>
          <p className="text-sm leading-relaxed text-fg-muted">
            Your browser generates a random 256-bit Vault Key and locks it with your master
            passphrase. Stackly&apos;s backend never sees your passphrase or your resource passwords.
          </p>

          <div className="rounded-lg border border-warning-tint/30 bg-warning-tint/10 p-4">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" strokeWidth={1.5} />
              <div className="space-y-1">
                <p className="text-xs font-semibold text-warning-bright">
                  Save your Emergency Kit
                </p>
                <p className="text-xs leading-relaxed text-fg-secondary">
                  Stackly generates a 24-character Recovery Code and printable Emergency Kit PDF
                  right after signup — the only way to recover your vault if you forget your
                  master passphrase.
                </p>
              </div>
            </div>
          </div>
        </div>

        <p className="relative font-mono text-[11px] text-fg-subtle">
          Zero-knowledge · Local SQLite or PostgreSQL · Multi-project mapping
        </p>
      </div>

      {/* Right card */}
      <div className="flex flex-1 items-center justify-center p-6">
        {emergencyKit ? (
          <div className="w-full max-w-md rounded-xl border border-hairline-strong bg-raised p-6 shadow-xl">
            <div className="mb-4 flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-brand-tint/35 bg-brand-tint/12 text-brand">
                <LifeBuoy className="h-4 w-4" strokeWidth={1.5} />
              </div>
              <div>
                <h2 className="text-base font-semibold tracking-tight text-fg-bright">
                  Save Your Emergency Kit
                </h2>
                <p className="text-xs text-fg-muted">
                  Shown once · Never stored in plaintext on the server
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="rounded-lg border border-brand-tint/35 bg-brand-tint/10 p-3.5">
                <p className="mb-1.5 font-mono text-[10px] font-medium uppercase tracking-wider text-brand">
                  24-Character Recovery Code
                </p>
                <code
                  data-testid="signup-recovery-code"
                  className="block break-all font-mono text-sm font-semibold tracking-wider text-fg-bright select-all"
                >
                  {emergencyKit.recoveryCode}
                </code>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  className="flex-1"
                  onClick={handleCopyRecoveryCode}
                >
                  {copiedCode ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-success" strokeWidth={1.75} />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                      Copy Code
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  className="flex-1"
                  onClick={handleDownloadKitPdf}
                >
                  <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Download Emergency Kit PDF
                </Button>
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-hairline bg-sunken p-3 text-xs text-fg-secondary">
                <input
                  id="confirm-saved-kit"
                  type="checkbox"
                  checked={savedConfirmed}
                  onChange={(e) => setSavedConfirmed(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 rounded accent-[var(--stackly-brand-solid)]"
                />
                <span>
                  I have saved my 24-character Recovery Code or Emergency Kit PDF in a safe place.
                </span>
              </label>

              <Button
                type="button"
                variant="primary"
                size="lg"
                className="w-full"
                disabled={!savedConfirmed}
                onClick={() => router.push('/')}
              >
                Continue to Workbench
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Button>
            </div>
          </div>
        ) : (
        <div className="w-full max-w-sm rounded-xl border border-hairline-strong bg-raised p-6 shadow-xl">
          <div className="mb-5 space-y-1.5">
            <div className="mb-3 flex items-center gap-2 lg:hidden">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-brand-solid text-white">
                <Layers className="h-3.5 w-3.5" strokeWidth={1.75} />
              </div>
              <span className="text-sm font-semibold text-fg-bright">Stackly</span>
            </div>
            <h2 className="text-lg font-semibold tracking-tight text-fg-bright">Create vault</h2>
            <p className="text-xs text-fg-muted">
              Choose a strong master passphrase (12+ characters).
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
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
                minLength={12}
                autoComplete="new-password"
                placeholder="At least 12 characters (e.g. 4 random words)"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                className="h-9 font-mono text-xs"
              />
              <div className="space-y-1 pt-0.5">
                <div className="grid grid-cols-4 gap-1">
                  {[1, 2, 3, 4].map((step) => (
                    <div
                      key={step}
                      className={cn(
                        'h-1 rounded-full transition-colors',
                        strength.score >= step ? strength.color : 'bg-fill-strong',
                      )}
                    />
                  ))}
                </div>
                <p className="text-[11px] text-fg-muted">{strength.label}</p>
              </div>
            </div>

            {showInvite ? (
              <div className="space-y-1.5">
                <label htmlFor="invite" className="block text-xs font-medium text-fg-secondary">
                  Invite Code
                </label>
                <Input
                  id="invite"
                  placeholder="Optional invite code"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  className="h-9 font-mono text-xs"
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowInvite(true)}
                className="text-[11px] text-fg-muted hover:text-fg"
              >
                Have an invite code?
              </button>
            )}

            {error && (
              <div className="rounded-md border border-danger-tint/30 bg-danger-tint/10 px-3 py-2 text-xs text-danger">
                {error}
              </div>
            )}

            <Button type="submit" variant="primary" size="lg" className="w-full" disabled={loading}>
              <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.5} />
              {loading ? 'Generating vault key...' : 'Create Zero-Knowledge Vault'}
              {!loading && <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />}
            </Button>
          </form>

          <p className="mt-5 text-center text-xs text-fg-muted">
            Already have a vault?{' '}
            <Link href="/login" className="font-medium text-brand hover:underline">
              Sign in
            </Link>
          </p>
        </div>
        )}
      </div>
    </div>
  );
}
