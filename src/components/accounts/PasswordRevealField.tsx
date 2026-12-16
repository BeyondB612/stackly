'use client';

import { Check, Copy, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useVault } from '@/components/vault/vault-context';
import { useSecretReveal } from '@/hooks/use-secret-reveal';

interface PasswordRevealFieldProps {
  accountId: string;
  onRequestUnlock: (afterUnlock: (vaultKey: CryptoKey) => void) => void;
}

export function PasswordRevealField({ accountId, onRequestUnlock }: PasswordRevealFieldProps) {
  const { user, vaultKey, isUnlocked } = useVault();
  const { plaintext, secondsLeft, loading, copied, error, reveal, hide, copyPassword } =
    useSecretReveal(accountId, user?.id ?? null);

  function handleRevealClick() {
    if (plaintext !== null) {
      hide();
      return;
    }
    if (vaultKey) {
      void reveal(vaultKey);
    } else {
      onRequestUnlock((key) => void reveal(key));
    }
  }

  function handleCopyClick() {
    if (vaultKey) {
      void copyPassword(vaultKey);
    } else {
      onRequestUnlock((key) => void copyPassword(key));
    }
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
          Password
        </span>
        {plaintext !== null ? (
          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-warning">
            Auto-hides in {secondsLeft}s
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-fg-subtle">
            {isUnlocked ? (
              <>
                <ShieldCheck className="h-3 w-3 text-success" strokeWidth={1.5} />
                Encrypted
              </>
            ) : (
              <>
                <Lock className="h-3 w-3 text-warning" strokeWidth={1.5} />
                Vault locked
              </>
            )}
          </span>
        )}
      </div>

      <div className="rounded-md border border-hairline-strong bg-sunken p-2.5">
        <div className="flex items-center justify-between gap-2">
          <code className="min-w-0 flex-1 break-all font-mono text-xs text-fg-bright select-all">
            {plaintext !== null ? plaintext : '••••••••••••••••'}
          </code>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={loading}
              onClick={handleRevealClick}
            >
              {plaintext !== null ? (
                <>
                  <EyeOff className="h-3 w-3" strokeWidth={1.5} />
                  Hide
                </>
              ) : (
                <>
                  <Eye className="h-3 w-3" strokeWidth={1.5} />
                  {loading ? 'Decrypting...' : 'Reveal'}
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={loading}
              onClick={handleCopyClick}
              title="Copy password to clipboard"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-success" strokeWidth={1.75} />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" strokeWidth={1.5} />
                  Copy
                </>
              )}
            </Button>
          </div>
        </div>
      </div>

      {error && <p className="text-[11px] text-danger">{error}</p>}
    </div>
  );
}
