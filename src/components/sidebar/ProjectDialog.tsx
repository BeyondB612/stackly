'use client';

import { useEffect, useState, type FormEvent } from 'react';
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
import type { ProjectRecord } from '@/lib/storage/types';
import { cn, PROJECT_COLORS, type ProjectColorId } from '@/lib/utils';

interface ProjectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project?: ProjectRecord | null;
  onSave: (input: { name: string; description: string; color: ProjectColorId }) => Promise<void>;
}

export function ProjectDialog({ open, onOpenChange, project, onSave }: ProjectDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState<ProjectColorId>('blue');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(project?.name ?? '');
      setDescription(project?.description ?? '');
      setColor(project?.color ?? 'blue');
      setError(null);
    }
  }, [open, project]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await onSave({ name: name.trim(), description: description.trim(), color });
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save project');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{project ? 'Edit Project' : 'New Project'}</DialogTitle>
          <DialogDescription>
            Group related dev resource accounts (e.g., Cloudflare, Resend, Stripe) under one project view.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="space-y-1.5">
            <label htmlFor="project-name" className="block text-xs font-medium text-fg-secondary">
              Project Name
            </label>
            <Input
              id="project-name"
              required
              autoFocus
              placeholder="e.g. SaaS Billing Platform"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="project-desc" className="block text-xs font-medium text-fg-secondary">
              Description
            </label>
            <Textarea
              id="project-desc"
              placeholder="Optional notes about this project and its services..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-fg-secondary">Color</span>
            <div className="flex flex-wrap gap-2">
              {PROJECT_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setColor(c.id)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors',
                    color === c.id
                      ? 'border-brand bg-brand-tint/15 text-brand'
                      : 'border-hairline-strong bg-sunken text-fg-muted hover:border-edge hover:text-fg',
                  )}
                >
                  <span className={cn('h-2 w-2 rounded-full', c.dot)} />
                  {c.label}
                </button>
              ))}
            </div>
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
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? 'Saving...' : project ? 'Save Changes' : 'Create Project'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
