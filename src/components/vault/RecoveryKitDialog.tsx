'use client';

import { useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Download,
  FileText,
  LifeBuoy,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useVault } from './vault-context';
import { apiFetch } from '@/lib/api/client';
import { createRecoveryBundleFromPassphrase } from '@/lib/crypto/vault';
import { downloadEmergencyKitPdf } from '@/lib/crypto/emergency-kit-pdf';
import type { PublicUser } from '@/lib/storage/types';

interface RecoveryKitDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function RecoveryKitDialog({ open, onOpenChange }: RecoveryKitDialogProps) {
  const { user, vaultParams, setSessionData } = useVault();

  const [currentPassphrase, setCurrentPassphrase] = useState('');
  const [generatedCode, setGeneratedCode] = useState<string | null>(null);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleClose(nextOpen: boolean) {
    if (!nextOpen) {
      setCurrentPassphrase('');
      setGeneratedCode(null);
      setGeneratedAt(null);
      setCopied(false);
      setError(null);
    }
    onOpenChange(nextOpen);
  }

  async function handleGenerate(e: FormEvent) {
    e.preventDefault();
    if (!vaultParams || !user) return;
    setError(null);
    setLoading(true);
    try {
      const bundle = await createRecoveryBundleFromPassphrase(currentPassphrase, vaultParams);
      const res = await apiFetch<{ user: PublicUser }>('/api/auth/recovery/setup', {
        method: 'POST',
        body: JSON.stringify({
          currentAuthSecret: bundle.currentAuthSecret,
          recoveryAuthSecret: bundle.recoveryAuthSecret,
          recoverySalt: bundle.recoverySalt,
          recoveryEncryptedVaultKey: bundle.recoveryEncryptedVaultKey,
          recoveryVaultKeyIv: bundle.recoveryVaultKeyIv,
        }),
      });
      setSessionData(res.user, vaultParams);
      setGeneratedCode(bundle.recoveryCode);
      setGeneratedAt(res.user.recoveryCreatedAt ?? new Date().toISOString());
      setCurrentPassphrase('');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to generate recovery code. Check your master passphrase.',
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleCopy() {
    if (!generatedCode) return;
    await navigator.clipboard.writeText(generatedCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function handleDownloadPdf() {
    if (!generatedCode || !user) return;
    downloadEmergencyKitPdf({
      email: user.email,
      recoveryCode: generatedCode,
      serverUrl: window.location.origin,
      createdAt: generatedAt ?? new Date().toISOString(),
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg border border-brand-tint/30 bg-brand-tint/12 text-brand">
            <LifeBuoy className="h-4 w-4" strokeWidth={1.5} />
          </div>
          <DialogTitle>Emergency Kit &amp; Recovery Code</DialogTitle>
          <DialogDescription>
            Your 24-character Recovery Code wraps a backup copy of your 256-bit Vault Key so you
            can recover your vault if you ever forget your master passphrase.
          </DialogDescription>
        </DialogHeader>

        {generatedCode ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-brand-tint/35 bg-brand-tint/10 p-3.5">
              <p className="mb-1.5 font-mono text-[10px] font-medium uppercase tracking-wider text-brand">
                New 24-Character Recovery Code (Shown Once)
              </p>
              <code
                data-testid="recovery-code-display"
                className="block break-all font-mono text-sm font-semibold tracking-wider text-fg-bright select-all"
              >
                {generatedCode}
              </code>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" className="flex-1" onClick={handleCopy}>
                {copied ? (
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
              <Button type="button" variant="primary" className="flex-1" onClick={handleDownloadPdf}>
                <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
                Download Kit PDF
              </Button>
            </div>

            <p className="text-[11px] leading-relaxed text-fg-muted">
              Any previous Recovery Code has been replaced and will no longer work. Print or store
              your Emergency Kit PDF safely offline.
            </p>

            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => handleClose(false)}>
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleGenerate} className="space-y-3.5">
            <div className="flex items-center justify-between rounded-md border border-hairline-strong bg-sunken px-3 py-2">
              <div className="flex items-center gap-2">
                {user?.hasRecoveryCode ? (
                  <ShieldCheck className="h-4 w-4 text-success" strokeWidth={1.5} />
                ) : (
                  <FileText className="h-4 w-4 text-warning" strokeWidth={1.5} />
                )}
                <div>
                  <p className="text-xs font-medium text-fg-bright">
                    {user?.hasRecoveryCode ? 'Recovery Code Active' : 'No Recovery Code Configured'}
                  </p>
                  {user?.recoveryCreatedAt && (
                    <p className="font-mono text-[10px] text-fg-muted">
                      Generated {new Date(user.recoveryCreatedAt).toLocaleDateString()}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="recovery-current-pass"
                className="block text-xs font-medium text-fg-secondary"
              >
                Confirm Master Passphrase
              </label>
              <Input
                id="recovery-current-pass"
                type="password"
                required
                autoComplete="current-password"
                placeholder="Enter current master passphrase"
                value={currentPassphrase}
                onChange={(e) => setCurrentPassphrase(e.target.value)}
                className="h-9 font-mono text-xs"
              />
              <p className="text-[11px] text-fg-muted">
                {user?.hasRecoveryCode
                  ? 'Generating a new code replaces your previous Recovery Code.'
                  : 'Your browser will unwrap your Vault Key locally and wrap a recovery copy.'}
              </p>
            </div>

            {error && (
              <div className="rounded-md border border-danger-tint/30 bg-danger-tint/10 px-2.5 py-1.5 text-xs text-danger">
                {error}
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => handleClose(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={loading}>
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
                {loading
                  ? 'Generating...'
                  : user?.hasRecoveryCode
                    ? 'Rotate Recovery Code'
                    : 'Generate Recovery Code'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
