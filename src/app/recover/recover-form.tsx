'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Download,
  KeyRound,
  Layers,
  LifeBuoy,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ThemeToggle } from '@/components/theme-toggle';
import { useVault } from '@/components/vault/vault-context';
import { apiFetch } from '@/lib/api/client';
import { downloadEmergencyKitPdf } from '@/lib/crypto/emergency-kit-pdf';
import {
  deriveKeysFromRecoveryCode,
  recoverVaultWithCode,
  type VaultParams,
} from '@/lib/crypto/vault';
import type { PublicUser } from '@/lib/storage/types';

export function RecoverForm() {
  const router = useRouter();
  const { setSessionData } = useVault();

  const [email, setEmail] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPassphrase, setNewPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rotatedKit, setRotatedKit] = useState<{
    email: string;
    recoveryCode: string;
    createdAt: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [savedConfirmed, setSavedConfirmed] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (newPassphrase.length < 12) {
      setError('New master passphrase must be at least 12 characters.');
      return;
    }
    if (newPassphrase !== confirmPassphrase) {
      setError('New master passphrases do not match.');
      return;
    }

    setLoading(true);
    try {
      const normalizedEmail = email.trim().toLowerCase();

      // Step 1: Fetch recovery KDF salt (anti-enumeration)
      const pre = await apiFetch<{ recoverySalt: string; kdfIterations: number }>(
        '/api/auth/recovery/prelogin',
        {
          method: 'POST',
          body: JSON.stringify({ email: normalizedEmail }),
        },
      );

      // Step 2: Derive recoveryAuthSecret locally and prove ownership before receiving wrapped DEK
      const { recoveryAuthSecret } = await deriveKeysFromRecoveryCode(
        recoveryCode,
        pre.recoverySalt,
        pre.kdfIterations,
      );

      const verified = await apiFetch<{
        recoveryEncryptedVaultKey: string;
        recoveryVaultKeyIv: string;
      }>('/api/auth/recovery/verify', {
        method: 'POST',
        body: JSON.stringify({
          email: normalizedEmail,
          recoveryAuthSecret,
        }),
      });

      // Step 3: Unwrap existing DEK with recovery code, re-wrap under new passphrase & rotate recovery code
      const recovered = await recoverVaultWithCode(
        recoveryCode,
        pre.recoverySalt,
        pre.kdfIterations,
        verified.recoveryEncryptedVaultKey,
        verified.recoveryVaultKeyIv,
        newPassphrase,
      );

      // Step 4: Atomically persist re-wrapped DEK + rotated recovery bundle, revoke old sessions, and sign in
      const completed = await apiFetch<{ user: PublicUser; vault: VaultParams }>(
        '/api/auth/recovery/complete',
        {
          method: 'POST',
          body: JSON.stringify({
            email: normalizedEmail,
            recoveryAuthSecret: recovered.recoveryAuthSecret,
            newAuthSecret: recovered.newAuthSecret,
            newKdfSalt: recovered.newKdfSalt,
            newKdfIterations: recovered.newKdfIterations,
            newEncryptedVaultKey: recovered.newEncryptedVaultKey,
            newVaultKeyIv: recovered.newVaultKeyIv,
            newRecoveryAuthSecret: recovered.newRecoveryAuthSecret,
            newRecoverySalt: recovered.newRecoverySalt,
            newRecoveryEncryptedVaultKey: recovered.newRecoveryEncryptedVaultKey,
            newRecoveryVaultKeyIv: recovered.newRecoveryVaultKeyIv,
          }),
        },
      );

      setSessionData(completed.user, completed.vault, recovered.vaultKey);
      setRotatedKit({
        email: completed.user.email,
        recoveryCode: recovered.newRecoveryCode,
        createdAt: new Date().toISOString().slice(0, 10),
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to recover vault. Verify your email and 24-character Recovery Code.',
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleCopyRotatedCode() {
    if (!rotatedKit) return;
    try {
      await navigator.clipboard.writeText(rotatedKit.recoveryCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Clipboard may be unavailable in non-interactive contexts
    }
  }

  function handleDownloadRotatedPdf() {
    if (!rotatedKit) return;
    downloadEmergencyKitPdf({
      email: rotatedKit.email,
      recoveryCode: rotatedKit.recoveryCode,
      createdAt: rotatedKit.createdAt,
      serverUrl: typeof window !== 'undefined' ? window.location.origin : '',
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
          className="pointer-events-none absolute -top-24 -left-24 h-96 w-96 rounded-full bg-brand-tint/12 blur-3xl"
        />
        <div className="relative flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-brand-solid text-white">
            <Layers className="h-4 w-4" strokeWidth={1.75} />
          </div>
          <span className="text-sm font-semibold tracking-tight text-fg-bright">Stackly</span>
        </div>

        <div className="relative max-w-md space-y-5">
          <div className="inline-flex items-center gap-2 rounded-full border border-hairline-strong bg-raised px-3 py-1 font-mono text-[11px] text-fg-secondary">
            <LifeBuoy className="h-3.5 w-3.5 text-brand" strokeWidth={1.5} />
            Zero-Knowledge Emergency Recovery
          </div>

          <h1 className="text-3xl font-semibold leading-tight tracking-tight text-fg-bright">
            Recover your vault without losing a single password.
          </h1>
          <p className="text-sm leading-relaxed text-fg-muted">
            Use the 24-character Recovery Code from your Emergency Kit PDF to unwrap your 256-bit
            Vault Key locally in your browser and lock it with a new master passphrase.
          </p>

          <div className="space-y-2 rounded-lg border border-hairline bg-raised/70 p-4 text-xs text-fg-secondary">
            <div className="flex items-center gap-2 font-medium text-fg-bright">
              <ShieldCheck className="h-3.5 w-3.5 text-success" strokeWidth={1.5} />
              What happens during recovery
            </div>
            <ul className="list-disc space-y-1 pl-5 text-fg-muted">
              <li>Your Recovery Code never leaves your browser in plaintext.</li>
              <li>All existing encrypted dev resource accounts stay 100% decryptable.</li>
              <li>All previous active sessions are signed out automatically.</li>
            </ul>
          </div>
        </div>

        <p className="relative font-mono text-[11px] text-fg-subtle">
          PBKDF2-SHA256 · HKDF-SHA256 · 120-bit Recovery Code
        </p>
      </div>

      {/* Right form card */}
      <div className="flex flex-1 items-center justify-center p-6">
        {rotatedKit ? (
          <div className="w-full max-w-md rounded-xl border border-hairline-strong bg-raised p-6 shadow-xl">
            <div className="mb-4 flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-brand-tint/30 bg-brand-tint/10 text-brand">
                <LifeBuoy className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <div>
                <h2 className="text-base font-semibold tracking-tight text-fg-bright">
                  Save Your New Emergency Kit
                </h2>
                <p className="text-xs text-fg-muted">
                  Your previous Recovery Code has been invalidated.
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <div className="rounded-lg border border-brand-tint/30 bg-brand-tint/10 p-3.5">
                <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-brand">
                  New 24-Character Recovery Code
                </div>
                <div
                  data-testid="recovery-code-display"
                  className="select-all font-mono text-sm font-semibold tracking-wider text-fg-bright"
                >
                  {rotatedKit.recoveryCode}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Button type="button" variant="secondary" onClick={handleCopyRotatedCode}>
                  {copiedCode ? (
                    <Check className="h-3.5 w-3.5 text-success" strokeWidth={1.75} />
                  ) : (
                    <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                  )}
                  {copiedCode ? 'Copied' : 'Copy Code'}
                </Button>
                <Button type="button" variant="primary" onClick={handleDownloadRotatedPdf}>
                  <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Download Emergency Kit PDF
                </Button>
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-hairline bg-surface/60 p-3 text-xs text-fg-secondary">
                <input
                  type="checkbox"
                  checked={savedConfirmed}
                  onChange={(e) => setSavedConfirmed(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 accent-[var(--accent)]"
                />
                <span>
                  I have saved my new 24-character Recovery Code or Emergency Kit PDF in a safe
                  place.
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
            <h2 className="text-lg font-semibold tracking-tight text-fg-bright">
              Recover your vault
            </h2>
            <p className="text-xs text-fg-muted">
              Enter your email, 24-character Recovery Code, and a new master passphrase.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="space-y-1.5">
              <label htmlFor="recover-email" className="block text-xs font-medium text-fg-secondary">
                Account Email
              </label>
              <Input
                id="recover-email"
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
              <label htmlFor="recover-code" className="block text-xs font-medium text-fg-secondary">
                24-Character Recovery Code
              </label>
              <Input
                id="recover-code"
                required
                autoComplete="off"
                spellCheck={false}
                placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                value={recoveryCode}
                onChange={(e) => setRecoveryCode(e.target.value)}
                className="h-9 font-mono text-xs uppercase tracking-wider"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="recover-new-pass" className="block text-xs font-medium text-fg-secondary">
                New Master Passphrase
              </label>
              <Input
                id="recover-new-pass"
                type="password"
                required
                minLength={12}
                autoComplete="new-password"
                placeholder="At least 12 characters"
                value={newPassphrase}
                onChange={(e) => setNewPassphrase(e.target.value)}
                className="h-9 font-mono text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="recover-confirm-pass" className="block text-xs font-medium text-fg-secondary">
                Confirm New Master Passphrase
              </label>
              <Input
                id="recover-confirm-pass"
                type="password"
                required
                minLength={12}
                autoComplete="new-password"
                placeholder="Re-enter new master passphrase"
                value={confirmPassphrase}
                onChange={(e) => setConfirmPassphrase(e.target.value)}
                className="h-9 font-mono text-xs"
              />
            </div>

            {error && (
              <div className="rounded-md border border-danger-tint/30 bg-danger-tint/10 px-3 py-2 text-xs text-danger">
                {error}
              </div>
            )}

            <Button type="submit" variant="primary" size="lg" className="w-full" disabled={loading}>
              <KeyRound className="h-3.5 w-3.5" strokeWidth={1.5} />
              {loading ? 'Unwrapping & resetting vault...' : 'Recover Vault & Reset Passphrase'}
              {!loading && <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />}
            </Button>
          </form>

          <p className="mt-5 text-center text-xs text-fg-muted">
            <Link href="/login" className="inline-flex items-center gap-1 font-medium text-brand hover:underline">
              <ArrowLeft className="h-3 w-3" strokeWidth={1.5} />
              Back to Sign in
            </Link>
          </p>
        </div>
        )}
      </div>
    </div>
  );
}
