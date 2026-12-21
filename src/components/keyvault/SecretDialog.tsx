'use client';

import { useEffect, useState } from 'react';
import { Check, Eye, EyeOff, KeyRound, Lock, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { useVault } from '@/components/vault/vault-context';
import type { SaveKeyVaultSecretInput } from '@/hooks/use-keyvault';
import type {
  KeyVaultSecretRecord,
  ProjectRecord,
  ResourceAccountRecord,
} from '@/lib/storage/types';
import {
  cn,
  ENVIRONMENT_OPTIONS,
  getProjectColorStyle,
  type EnvironmentId,
} from '@/lib/utils';

interface SecretDialogProps {
  open: boolean;
  editing: KeyVaultSecretRecord | null;
  defaultProjectIds: string[];
  allProjects: ProjectRecord[];
  allAccounts: ResourceAccountRecord[];
  onClose: () => void;
  onRequestUnlock: (afterUnlock: (vaultKey: CryptoKey) => void) => void;
  onSave: (
    input: SaveKeyVaultSecretInput,
    vaultKey: CryptoKey,
  ) => Promise<void>;
}

const SECRET_NAME_REGEX = /^[A-Za-z0-9._-]+$/;

export function SecretDialog({
  open,
  editing,
  defaultProjectIds,
  allProjects,
  allAccounts,
  onClose,
  onRequestUnlock,
  onSave,
}: SecretDialogProps) {
  const { vaultKey } = useVault();

  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [showValue, setShowValue] = useState(false);
  const [description, setDescription] = useState('');
  const [environment, setEnvironment] = useState<EnvironmentId | ''>('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [accountId, setAccountId] = useState<string>('');
  const [expiresAtLocal, setExpiresAtLocal] = useState('');
  const [projectIds, setProjectIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setShowValue(false);
    if (editing) {
      setName(editing.name);
      setValue('');
      setDescription(editing.description);
      setEnvironment(editing.environment ?? '');
      setTagsRaw(editing.tags.join(', '));
      setAccountId(editing.accountId ?? '');
      setExpiresAtLocal(editing.expiresAt ? editing.expiresAt.slice(0, 16) : '');
      setProjectIds(editing.projects.map((p) => p.id));
    } else {
      setName('');
      setValue('');
      setDescription('');
      setEnvironment('');
      setTagsRaw('');
      setAccountId('');
      setExpiresAtLocal('');
      setProjectIds(defaultProjectIds);
    }
  }, [open, editing, defaultProjectIds]);

  if (!open) return null;

  function toggleProject(id: string) {
    setProjectIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function submitWithKey(activeVaultKey: CryptoKey) {
    setError('');
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Secret name is required.');
      return;
    }
    if (!SECRET_NAME_REGEX.test(trimmedName)) {
      setError('Secret name may only contain letters, numbers, dots, underscores, and hyphens.');
      return;
    }
    if (!editing && !value) {
      setError('Secret value is required.');
      return;
    }

    const tags = tagsRaw
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    const expiresAt = expiresAtLocal ? new Date(expiresAtLocal).toISOString() : null;

    setSubmitting(true);
    try {
      await onSave(
        {
          name: trimmedName,
          value: value || undefined,
          description: description.trim(),
          environment: environment || null,
          tags,
          accountId: accountId || null,
          expiresAt,
          projectIds,
        },
        activeVaultKey,
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save secret');
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!vaultKey) {
      onRequestUnlock((unlockedKey) => {
        void submitWithKey(unlockedKey);
      });
      return;
    }
    void submitWithKey(vaultKey);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-xl border border-hairline-strong bg-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-hairline px-5 py-3.5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-brand" strokeWidth={1.5} />
            <h2 className="text-sm font-semibold text-fg-bright">
              {editing ? `Edit Secret (${editing.name})` : 'New KeyVault Secret'}
            </h2>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close dialog">
            <X className="h-4 w-4" strokeWidth={1.5} />
          </Button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="kv-name" className="block text-xs font-medium text-fg-secondary">
              Secret Name
            </label>
            <Input
              id="kv-name"
              placeholder="e.g. RESEND_API_KEY"
              className="font-mono"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoFocus
            />
            <p className="font-mono text-[10px] text-fg-subtle">
              Letters, numbers, dots, underscores, hyphens. Unique within each linked project.
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="kv-value" className="block text-xs font-medium text-fg-secondary">
                {editing
                  ? `Rotate Secret Value (optional — creates v${editing.currentVersion + 1})`
                  : 'Secret Value'}
              </label>
              <button
                type="button"
                onClick={() => setShowValue((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] text-fg-muted hover:text-fg"
              >
                {showValue ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                {showValue ? 'Hide' : 'Show'}
              </button>
            </div>
            {showValue ? (
              <Textarea
                id="kv-value"
                rows={3}
                className="font-mono text-xs"
                placeholder={
                  editing
                    ? 'Leave blank to keep current value unchanged'
                    : 'Paste API key, token, or secret value...'
                }
                value={value}
                onChange={(e) => setValue(e.target.value)}
                required={!editing}
              />
            ) : (
              <Input
                id="kv-value"
                type="password"
                className="font-mono"
                placeholder={
                  editing
                    ? 'Leave blank to keep current value unchanged'
                    : 'Paste API key, token, or secret value...'
                }
                value={value}
                onChange={(e) => setValue(e.target.value)}
                required={!editing}
                autoComplete="new-password"
              />
            )}
            <p className="flex items-center gap-1 font-mono text-[10px] text-fg-subtle">
              <Lock className="h-3 w-3" strokeWidth={1.5} />
              Encrypted locally in your browser (AES-256-GCM) before upload.
            </p>
          </div>

          {/* Linked Projects (0..N) */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-fg-secondary">
              Linked Projects (optional)
            </span>
            {allProjects.length === 0 ? (
              <p className="text-xs text-fg-subtle">
                No projects yet. You can create this secret unassigned and link it to projects later.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {allProjects.map((project) => {
                  const selected = projectIds.includes(project.id);
                  const c = getProjectColorStyle(project.color);
                  return (
                    <button
                      key={project.id}
                      type="button"
                      onClick={() => toggleProject(project.id)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors',
                        selected
                          ? c.badge
                          : 'border-hairline bg-raised text-fg-muted hover:border-edge hover:text-fg',
                      )}
                    >
                      <span className={cn('h-1.5 w-1.5 rounded-full', c.dot)} />
                      {project.name}
                      {selected && <Check className="h-3 w-3" strokeWidth={2} />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Optional Resource Account (0..1) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="kv-account" className="block text-xs font-medium text-fg-secondary">
                Service Account (optional)
              </label>
              <select
                id="kv-account"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="h-9 w-full rounded-md border border-hairline-strong bg-sunken px-2.5 text-xs text-fg focus:border-brand focus:outline-none"
              >
                <option value="">None</option>
                {allAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({acc.email})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="kv-env" className="block text-xs font-medium text-fg-secondary">
                Environment
              </label>
              <select
                id="kv-env"
                value={environment}
                onChange={(e) => setEnvironment(e.target.value as EnvironmentId | '')}
                className="h-9 w-full rounded-md border border-hairline-strong bg-sunken px-2.5 text-xs text-fg focus:border-brand focus:outline-none"
              >
                <option value="">None</option>
                {ENVIRONMENT_OPTIONS.map((env) => (
                  <option key={env.id} value={env.id}>
                    {env.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="kv-tags" className="block text-xs font-medium text-fg-secondary">
                Tags (comma-separated)
              </label>
              <Input
                id="kv-tags"
                placeholder="email, billing, webhook"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="kv-expires" className="block text-xs font-medium text-fg-secondary">
                Expires At (optional)
              </label>
              <Input
                id="kv-expires"
                type="datetime-local"
                value={expiresAtLocal}
                onChange={(e) => setExpiresAtLocal(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="kv-desc" className="block text-xs font-medium text-fg-secondary">
              Description &amp; Notes
            </label>
            <Textarea
              id="kv-desc"
              rows={2}
              placeholder="Where this secret is used, rotation cadence, etc."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          {error && (
            <div className="rounded-md border border-danger-tint/40 bg-danger-tint/10 px-3 py-2 text-xs text-danger">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-hairline pt-3">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={submitting}>
              {submitting ? 'Encrypting & saving...' : editing ? 'Save Changes' : 'Create Secret'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
