'use client';

import { useState, type FormEvent } from 'react';
import { KeyRound } from 'lucide-react';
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
import { rotateVaultPassphrase, type VaultParams } from '@/lib/crypto/vault';
import type { PublicUser } from '@/lib/storage/types';

interface ChangePassphraseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ChangePassphraseDialog({ open, onOpenChange }: ChangePassphraseDialogProps) {
  const { vaultParams, setSessionData } = useVault();
  const [currentPassphrase, setCurrentPassphrase] = useState('');
  const [newPassphrase, setNewPassphrase] = useState('');
  const [confirmNew, setConfirmNew] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(false);

    if (!vaultParams) return;
    if (newPassphrase.length < 12) {
      setError('New master passphrase must be at least 12 characters.');
      return;
    }
    if (newPassphrase !== confirmNew) {
      setError('New passphrases do not match.');
      return;
    }

    setLoading(true);
    try {
      const rotated = await rotateVaultPassphrase(currentPassphrase, newPassphrase, vaultParams);

      const res = await apiFetch<{ user: PublicUser; vault: VaultParams }>('/api/auth/vault-key', {
        method: 'PATCH',
        body: JSON.stringify({
          currentAuthSecret: rotated.currentAuthSecret,
          newAuthSecret: rotated.newAuthSecret,
          newKdfSalt: rotated.newKdfSalt,
          newKdfIterations: rotated.newKdfIterations,
          newEncryptedVaultKey: rotated.newEncryptedVaultKey,
          newVaultKeyIv: rotated.newVaultKeyIv,
        }),
      });

      setSessionData(res.user, res.vault, rotated.vaultKey);
      setCurrentPassphrase('');
      setNewPassphrase('');
      setConfirmNew('');
      setSuccess(true);
      setTimeout(() => {
        setSuccess(false);
        onOpenChange(false);
      }, 900);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Current passphrase is incorrect or update failed.',
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Change Master Passphrase</DialogTitle>
          <DialogDescription>
            Re-wraps your Vault Key locally without re-encrypting any saved resource accounts.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-fg-secondary">
              Current Master Passphrase
            </label>
            <Input
              type="password"
              required
              value={currentPassphrase}
              onChange={(e) => setCurrentPassphrase(e.target.value)}
              className="font-mono"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-fg-secondary">
              New Master Passphrase (12+ chars)
            </label>
            <Input
              type="password"
              required
              minLength={12}
              value={newPassphrase}
              onChange={(e) => setNewPassphrase(e.target.value)}
              className="font-mono"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-fg-secondary">
              Confirm New Passphrase
            </label>
            <Input
              type="password"
              required
              minLength={12}
              value={confirmNew}
              onChange={(e) => setConfirmNew(e.target.value)}
              className="font-mono"
            />
          </div>

          {error && (
            <div className="rounded-md border border-danger-tint/30 bg-danger-tint/10 px-2.5 py-1.5 text-xs text-danger">
              {error}
            </div>
          )}

          {success && (
            <div className="rounded-md border border-success-tint/30 bg-success-tint/10 px-2.5 py-1.5 text-xs text-success">
              Master passphrase updated.
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={loading}>
              <KeyRound className="h-3.5 w-3.5" strokeWidth={1.5} />
              {loading ? 'Re-wrapping key...' : 'Update Passphrase'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
