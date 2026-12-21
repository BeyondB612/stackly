'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, FileUp, Upload } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useVault } from '@/components/vault/vault-context';
import {
  parseAccountsFile,
  parseSecretsFile,
  type ImportRowError,
  type ParsedAccountImport,
  type ParsedSecretImport,
} from '@/lib/import-parser';
import type { ProjectRecord } from '@/lib/storage/types';
import { cn, getProjectColorStyle } from '@/lib/utils';

export type ImportMode = 'accounts' | 'secrets';

interface ImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: ImportMode;
  projects: ProjectRecord[];
  defaultProjectId?: string;
  onImportAccounts: (
    items: ParsedAccountImport[],
    projectIds: string[],
    vaultKey: CryptoKey,
    onProgress: (done: number, total: number) => void,
  ) => Promise<{ imported: number; failed: string[] }>;
  onImportSecrets: (
    items: ParsedSecretImport[],
    projectIds: string[],
    vaultKey: CryptoKey,
    onProgress: (done: number, total: number) => void,
  ) => Promise<{ imported: number; failed: string[] }>;
  onRequestUnlock: (afterUnlock: (vaultKey: CryptoKey) => void) => void;
}

export function ImportDialog({
  open,
  onOpenChange,
  mode,
  projects,
  defaultProjectId,
  onImportAccounts,
  onImportSecrets,
  onRequestUnlock,
}: ImportDialogProps) {
  const { vaultKey } = useVault();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [filename, setFilename] = useState('');
  const [accounts, setAccounts] = useState<ParsedAccountImport[]>([]);
  const [secrets, setSecrets] = useState<ParsedSecretImport[]>([]);
  const [parseErrors, setParseErrors] = useState<ImportRowError[]>([]);
  const [projectIds, setProjectIds] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [importFailures, setImportFailures] = useState<string[]>([]);
  const [importedCount, setImportedCount] = useState<number | null>(null);

  useEffect(() => {
    if (open) {
      setFilename('');
      setAccounts([]);
      setSecrets([]);
      setParseErrors([]);
      setProjectIds(defaultProjectId ? new Set([defaultProjectId]) : new Set());
      setImporting(false);
      setProgress(null);
      setImportFailures([]);
      setImportedCount(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }, [open, mode, defaultProjectId]);

  const parsedCount = mode === 'accounts' ? accounts.length : secrets.length;

  function toggleProject(id: string) {
    setProjectIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const text = await file.text();
    setFilename(file.name);
    setImportFailures([]);
    setImportedCount(null);

    if (mode === 'accounts') {
      const result = parseAccountsFile(text, file.name);
      setAccounts(result.items);
      setSecrets([]);
      setParseErrors(result.errors);
    } else {
      const result = parseSecretsFile(text, file.name);
      setSecrets(result.items);
      setAccounts([]);
      setParseErrors(result.errors);
    }
  }

  async function executeImport(activeKey: CryptoKey) {
    setImporting(true);
    setImportFailures([]);
    setImportedCount(null);
    setProgress({ done: 0, total: parsedCount });

    try {
      const selectedProjects = Array.from(projectIds);
      const result =
        mode === 'accounts'
          ? await onImportAccounts(accounts, selectedProjects, activeKey, (done, total) =>
              setProgress({ done, total }),
            )
          : await onImportSecrets(secrets, selectedProjects, activeKey, (done, total) =>
              setProgress({ done, total }),
            );

      setImportedCount(result.imported);
      setImportFailures(result.failed);

      if (result.failed.length === 0) {
        onOpenChange(false);
      }
    } catch (err) {
      setImportFailures([err instanceof Error ? err.message : 'Import failed']);
    } finally {
      setImporting(false);
      setProgress(null);
    }
  }

  function handleSubmit() {
    if (parsedCount === 0 || importing) return;
    if (vaultKey) {
      void executeImport(vaultKey);
    } else {
      onRequestUnlock((key) => void executeImport(key));
    }
  }

  const acceptAttr =
    mode === 'accounts'
      ? '.csv,.tsv,.txt,.json,text/csv,text/tab-separated-values,application/json'
      : '.env,.txt,.csv,.json,text/plain';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {mode === 'accounts' ? 'Import Resource Accounts' : 'Import KeyVault Secrets'}
          </DialogTitle>
          <DialogDescription>
            {mode === 'accounts'
              ? 'Select a local CSV or JSON file (Name, Email, Password, Link). Values are encrypted locally in your browser before upload.'
              : 'Select a local .env, JSON, or CSV file (Name, Value, Expiration). Values are encrypted locally in your browser before upload.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* File selector */}
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept={acceptAttr}
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="flex w-full items-center justify-between gap-3 rounded-md border border-dashed border-hairline-strong bg-sunken px-3.5 py-3 text-left transition-colors hover:border-brand/50 hover:bg-raised disabled:opacity-50"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-hairline bg-raised text-fg-muted">
                  <FileUp className="h-4 w-4" strokeWidth={1.5} />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-fg-bright">
                    {filename || 'Choose a local file...'}
                  </p>
                  <p className="font-mono text-[10px] text-fg-subtle">
                    {mode === 'accounts'
                      ? 'Supports .csv (Chrome, 1Password, Bitwarden, custom) and .json'
                      : 'Supports .env, .json (key-value map or array), and .csv'}
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded border border-hairline-strong bg-raised px-2 py-1 text-[11px] font-medium text-fg-secondary">
                Browse
              </span>
            </button>
          </div>

          {/* Parse summary & preview */}
          {filename && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                <span className="rounded border border-success-tint/30 bg-success-tint/10 px-2 py-0.5 text-success">
                  {parsedCount} ready to import
                </span>
                {parseErrors.length > 0 && (
                  <span className="rounded border border-warning-tint/30 bg-warning-tint/10 px-2 py-0.5 text-warning">
                    {parseErrors.length} skipped
                  </span>
                )}
              </div>

              {parsedCount > 0 && (
                <div className="max-h-44 overflow-auto rounded-md border border-hairline bg-sunken">
                  <table className="w-full table-fixed border-collapse text-left">
                    <thead className="sticky top-0 border-b border-hairline bg-raised">
                      {mode === 'accounts' ? (
                        <tr>
                          <th className="w-[26%] px-2.5 py-1.5 font-mono text-[10px] uppercase text-fg-subtle">
                            Name
                          </th>
                          <th className="w-[28%] px-2.5 py-1.5 font-mono text-[10px] uppercase text-fg-subtle">
                            Email
                          </th>
                          <th className="w-[20%] px-2.5 py-1.5 font-mono text-[10px] uppercase text-fg-subtle">
                            Password
                          </th>
                          <th className="w-[26%] px-2.5 py-1.5 font-mono text-[10px] uppercase text-fg-subtle">
                            Link
                          </th>
                        </tr>
                      ) : (
                        <tr>
                          <th className="w-[46%] px-2.5 py-1.5 font-mono text-[10px] uppercase text-fg-subtle">
                            Name
                          </th>
                          <th className="w-[26%] px-2.5 py-1.5 font-mono text-[10px] uppercase text-fg-subtle">
                            Value
                          </th>
                          <th className="w-[28%] px-2.5 py-1.5 font-mono text-[10px] uppercase text-fg-subtle">
                            Expiration
                          </th>
                        </tr>
                      )}
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {mode === 'accounts'
                        ? accounts.slice(0, 50).map((acc, idx) => (
                            <tr key={`${acc.name}-${idx}`}>
                              <td className="truncate px-2.5 py-1.5 text-xs text-fg-bright">
                                {acc.name}
                              </td>
                              <td className="truncate px-2.5 py-1.5 font-mono text-[11px] text-fg-muted">
                                {acc.email}
                              </td>
                              <td className="truncate px-2.5 py-1.5 font-mono text-[11px] text-fg-subtle">
                                ••••••••
                              </td>
                              <td className="truncate px-2.5 py-1.5 font-mono text-[11px] text-fg-subtle">
                                {acc.serviceUrl || '—'}
                              </td>
                            </tr>
                          ))
                        : secrets.slice(0, 50).map((sec, idx) => (
                            <tr key={`${sec.name}-${idx}`}>
                              <td className="truncate px-2.5 py-1.5 font-mono text-xs text-fg-bright">
                                {sec.name}
                              </td>
                              <td className="truncate px-2.5 py-1.5 font-mono text-[11px] text-fg-subtle">
                                ••••••••
                              </td>
                              <td className="truncate px-2.5 py-1.5 font-mono text-[11px] text-fg-muted">
                                {sec.expiresAt
                                  ? new Date(sec.expiresAt).toLocaleDateString()
                                  : 'Never'}
                              </td>
                            </tr>
                          ))}
                    </tbody>
                  </table>
                  {parsedCount > 50 && (
                    <p className="border-t border-hairline px-2.5 py-1.5 font-mono text-[10px] text-fg-subtle">
                      Showing first 50 of {parsedCount} items
                    </p>
                  )}
                </div>
              )}

              {parseErrors.length > 0 && (
                <div className="max-h-24 overflow-y-auto rounded-md border border-warning-tint/30 bg-warning-tint/10 p-2.5 text-[11px] text-warning space-y-0.5">
                  {parseErrors.slice(0, 10).map((err, idx) => (
                    <p key={idx} className="font-mono">
                      Row {err.row}: {err.message}
                    </p>
                  ))}
                  {parseErrors.length > 10 && (
                    <p className="font-mono">...and {parseErrors.length - 10} more skipped rows</p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Optional project assignment */}
          {projects.length > 0 && parsedCount > 0 && (
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-fg-secondary">
                Link imported items to projects (optional)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {projects.map((project) => {
                  const selected = projectIds.has(project.id);
                  const c = getProjectColorStyle(project.color);
                  return (
                    <button
                      key={project.id}
                      type="button"
                      disabled={importing}
                      onClick={() => toggleProject(project.id)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors',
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
            </div>
          )}

          {/* Import result / failures */}
          {importFailures.length > 0 && (
            <div className="max-h-28 overflow-y-auto rounded-md border border-danger-tint/40 bg-danger-tint/10 p-2.5 text-xs text-danger space-y-1">
              <div className="flex items-center gap-1.5 font-medium">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                {importedCount !== null
                  ? `Imported ${importedCount}, failed ${importFailures.length}:`
                  : 'Import errors:'}
              </div>
              {importFailures.slice(0, 10).map((msg, idx) => (
                <p key={idx} className="font-mono text-[11px]">
                  {msg}
                </p>
              ))}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            disabled={importing}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={parsedCount === 0 || importing}
            onClick={handleSubmit}
          >
            <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
            {importing && progress
              ? `Encrypting & Importing (${progress.done}/${progress.total})...`
              : `Encrypt & Import (${parsedCount})`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
