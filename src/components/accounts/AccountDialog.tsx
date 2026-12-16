'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { useVault } from '@/components/vault/vault-context';
import { encryptSecret } from '@/lib/crypto/vault';
import type { CreateAccountPayload, UpdateAccountPayload } from '@/hooks/use-accounts';
import type { ProjectRecord, ResourceAccountRecord } from '@/lib/storage/types';
import {
  cn,
  ENVIRONMENT_OPTIONS,
  getProjectColorStyle,
  type EnvironmentId,
} from '@/lib/utils';

interface AccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  account?: ResourceAccountRecord | null;
  defaultProjectId?: string;
  projects: ProjectRecord[];
  onCreate: (payload: CreateAccountPayload) => Promise<void>;
  onUpdate: (id: string, payload: UpdateAccountPayload) => Promise<void>;
  onRequestUnlock: (afterUnlock: (vaultKey: CryptoKey) => void) => void;
}

function generateStrongPassword(length = 24): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_+=';
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function AccountDialog({
  open,
  onOpenChange,
  account,
  defaultProjectId,
  projects,
  onCreate,
  onUpdate,
  onRequestUnlock,
}: AccountDialogProps) {
  const { user, vaultKey } = useVault();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [serviceUrl, setServiceUrl] = useState('');
  const [description, setDescription] = useState('');
  const [environment, setEnvironment] = useState<EnvironmentId | null>(null);
  const [tagsInput, setTagsInput] = useState('');
  const [projectIds, setProjectIds] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(account?.name ?? '');
      setEmail(account?.email ?? '');
      setPassword('');
      setServiceUrl(account?.serviceUrl ?? '');
      setDescription(account?.description ?? '');
      setEnvironment(account?.environment ?? null);
      setTagsInput(account?.tags.join(', ') ?? '');
      if (account) {
        setProjectIds(new Set(account.projects.map((p) => p.id)));
      } else if (defaultProjectId) {
        setProjectIds(new Set([defaultProjectId]));
      } else {
        setProjectIds(new Set());
      }
      setError(null);
    }
  }, [open, account, defaultProjectId]);

  function toggleProject(id: string) {
    setProjectIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function executeSave(activeKey: CryptoKey | null) {
    if (!user) return;
    setSaving(true);
    setError(null);

    try {
      const tags = tagsInput
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);

      const selectedProjects = Array.from(projectIds);

      if (account) {
        const payload: UpdateAccountPayload = {
          name: name.trim(),
          email: email.trim(),
          description: description.trim(),
          serviceUrl: serviceUrl.trim(),
          environment,
          tags,
          projectIds: selectedProjects,
        };

        if (password.length > 0) {
          if (!activeKey) {
            onRequestUnlock((key) => void executeSave(key));
            return;
          }
          const enc = await encryptSecret(activeKey, password, user.id);
          payload.passwordCiphertext = enc.passwordCiphertext;
          payload.passwordIv = enc.passwordIv;
          payload.cryptoVersion = enc.cryptoVersion;
        }

        await onUpdate(account.id, payload);
      } else {
        if (!password) {
          setError('Password is required.');
          return;
        }
        if (!activeKey) {
          onRequestUnlock((key) => void executeSave(key));
          return;
        }

        const enc = await encryptSecret(activeKey, password, user.id);
        await onCreate({
          name: name.trim(),
          email: email.trim(),
          passwordCiphertext: enc.passwordCiphertext,
          passwordIv: enc.passwordIv,
          cryptoVersion: enc.cryptoVersion,
          description: description.trim(),
          serviceUrl: serviceUrl.trim(),
          environment,
          tags,
          projectIds: selectedProjects,
        });
      }

      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save resource account');
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void executeSave(vaultKey);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{account ? 'Edit Resource Account' : 'New Dev Resource Account'}</DialogTitle>
          <DialogDescription>
            Passwords are encrypted in your browser with AES-256-GCM before saving.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="acc-name" className="block text-xs font-medium text-fg-secondary">
                Account / Service Name *
              </label>
              <Input
                id="acc-name"
                required
                autoFocus
                placeholder="e.g. Cloudflare DNS, Resend Prod"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="acc-email" className="block text-xs font-medium text-fg-secondary">
                Email / Username *
              </label>
              <Input
                id="acc-email"
                required
                placeholder="ops@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="font-mono"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="acc-password" className="block text-xs font-medium text-fg-secondary">
                Password {account ? '(leave blank to keep current)' : '*'}
              </label>
              <button
                type="button"
                onClick={() => setPassword(generateStrongPassword())}
                className="inline-flex items-center gap-1 text-[11px] text-brand hover:underline"
              >
                <RefreshCw className="h-3 w-3" strokeWidth={1.5} />
                Generate strong password
              </button>
            </div>
            <Input
              id="acc-password"
              type="text"
              required={!account}
              autoComplete="off"
              placeholder={account ? '•••••••••••• (unchanged)' : 'Enter password to encrypt'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="font-mono"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="acc-url" className="block text-xs font-medium text-fg-secondary">
              Service Link
            </label>
            <Input
              id="acc-url"
              type="url"
              placeholder="https://dash.cloudflare.com"
              value={serviceUrl}
              onChange={(e) => setServiceUrl(e.target.value)}
              className="font-mono"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-fg-secondary">Environment</span>
              <div className="flex flex-wrap gap-1">
                {ENVIRONMENT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setEnvironment(environment === opt.id ? null : opt.id)}
                    className={cn(
                      'rounded-md border px-2 py-1 font-mono text-[11px] transition-colors',
                      environment === opt.id
                        ? opt.badge
                        : 'border-hairline-strong bg-sunken text-fg-muted hover:text-fg',
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="acc-tags" className="block text-xs font-medium text-fg-secondary">
                Tags (comma-separated)
              </label>
              <Input
                id="acc-tags"
                placeholder="email, dns, billing"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                className="font-mono"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="acc-desc" className="block text-xs font-medium text-fg-secondary">
              Description
            </label>
            <Textarea
              id="acc-desc"
              placeholder="Account purpose, 2FA recovery notes, billing tier..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          {projects.length > 0 && (
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-fg-secondary">
                Link to Projects
              </span>
              <div className="flex flex-wrap gap-1.5">
                {projects.map((p) => {
                  const checked = projectIds.has(p.id);
                  const c = getProjectColorStyle(p.color);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleProject(p.id)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors',
                        checked
                          ? c.badge
                          : 'border-hairline-strong bg-sunken text-fg-muted hover:text-fg',
                      )}
                    >
                      <span className={cn('h-1.5 w-1.5 rounded-full', c.dot)} />
                      {p.name}
                      {checked && <Check className="h-3 w-3" strokeWidth={2} />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-md border border-danger-tint/30 bg-danger-tint/10 px-2.5 py-1.5 text-xs text-danger">
              {error}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? 'Encrypting & saving...' : account ? 'Save Changes' : 'Encrypt & Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
