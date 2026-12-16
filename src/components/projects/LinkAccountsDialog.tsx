'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Check } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import type { ProjectRecord, ResourceAccountRecord } from '@/lib/storage/types';
import { cn, extractDomain } from '@/lib/utils';

interface LinkAccountsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: ProjectRecord | null;
  allAccounts: ResourceAccountRecord[];
  onSave: (projectId: string, accountIds: string[]) => Promise<void>;
}

export function LinkAccountsDialog({
  open,
  onOpenChange,
  project,
  allAccounts,
  onSave,
}: LinkAccountsDialogProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && project) {
      const linked = new Set(
        allAccounts
          .filter((acc) => acc.projects.some((p) => p.id === project.id))
          .map((acc) => acc.id),
      );
      setSelectedIds(linked);
    }
  }, [open, project, allAccounts]);

  function toggle(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!project) return;
    setSaving(true);
    try {
      await onSave(project.id, Array.from(selectedIds));
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Link Dev Resources to {project?.name}</DialogTitle>
          <DialogDescription>
            Select existing resource accounts to show in this project view. Accounts can belong to multiple projects.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit}>
          <div className="max-h-72 space-y-1 overflow-y-auto pr-1">
            {allAccounts.length === 0 ? (
              <p className="py-6 text-center text-xs text-fg-muted">
                No dev resource accounts created yet.
              </p>
            ) : (
              allAccounts.map((acc) => {
                const checked = selectedIds.has(acc.id);
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => toggle(acc.id)}
                    className={cn(
                      'flex w-full items-center justify-between rounded-md border px-2.5 py-2 text-left transition-colors',
                      checked
                        ? 'border-brand/50 bg-brand-tint/10'
                        : 'border-hairline bg-sunken hover:border-edge',
                    )}
                  >
                    <div className="min-w-0 pr-2">
                      <p className="truncate text-xs font-medium text-fg">{acc.name}</p>
                      <p className="truncate font-mono text-[11px] text-fg-muted">
                        {acc.email}
                        {acc.serviceUrl ? ` · ${extractDomain(acc.serviceUrl)}` : ''}
                      </p>
                    </div>
                    <div
                      className={cn(
                        'flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                        checked
                          ? 'border-brand-solid bg-brand-solid text-white'
                          : 'border-edge bg-raised',
                      )}
                    >
                      {checked && <Check className="h-3 w-3" strokeWidth={2.5} />}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? 'Saving...' : `Save Links (${selectedIds.size})`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
