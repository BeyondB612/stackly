'use client';

import { useState, type FormEvent } from 'react';
import { KeyRound, Lock } from 'lucide-react';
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

interface VaultUnlockOverlayProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUnlocked?: (vaultKey: CryptoKey) => void;
  reason?: string;
}

export function VaultUnlockOverlay({
  open,
  onOpenChange,
  onUnlocked,
  reason,
}: VaultUnlockOverlayProps) {
  const { user, unlockWithPassphrase } = useVault();
  const [passphrase, setPassphrase] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const key = await unlockWithPassphrase(passphrase);
      setPassphrase('');
      onUnlocked?.(key);
      onOpenChange(false);
    } catch {
      setError('Incorrect master passphrase. Unable to unwrap vault key locally.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg border border-brand-tint/30 bg-brand-tint/12 text-brand">
            <Lock className="h-4 w-4" strokeWidth={1.5} />
          </div>
          <DialogTitle>Unlock Vault</DialogTitle>
          <DialogDescription>
            {reason ||
              'Enter your master passphrase to unwrap your 256-bit Vault Key in browser memory.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3">
          {user && (
            <div className="rounded-md border border-hairline bg-sunken px-2.5 py-1.5 font-mono text-[11px] text-fg-muted">
              {user.email}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="unlock-passphrase" className="block text-xs font-medium text-fg-secondary">
              Master Passphrase
            </label>
            <Input
              id="unlock-passphrase"
              type="password"
              required
              autoFocus
              autoComplete="current-password"
              placeholder="Enter master passphrase"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              className="h-9 font-mono text-xs"
            />
          </div>

          {error && (
            <div className="rounded-md border border-danger-tint/30 bg-danger-tint/10 px-2.5 py-1.5 text-xs text-danger">
              {error}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={loading}>
              <KeyRound className="h-3.5 w-3.5" strokeWidth={1.5} />
              {loading ? 'Unlocking...' : 'Unlock'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
