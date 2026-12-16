import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function extractDomain(url: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export const PROJECT_COLORS = [
  { id: 'blue', label: 'Blue', dot: 'bg-blue-500', badge: 'bg-blue-500/12 text-blue-600 dark:text-blue-400 border-blue-500/25' },
  { id: 'emerald', label: 'Emerald', dot: 'bg-emerald-500', badge: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25' },
  { id: 'amber', label: 'Amber', dot: 'bg-amber-500', badge: 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25' },
  { id: 'violet', label: 'Violet', dot: 'bg-violet-500', badge: 'bg-violet-500/12 text-violet-700 dark:text-violet-400 border-violet-500/25' },
  { id: 'rose', label: 'Rose', dot: 'bg-rose-500', badge: 'bg-rose-500/12 text-rose-700 dark:text-rose-400 border-rose-500/25' },
  { id: 'cyan', label: 'Cyan', dot: 'bg-cyan-500', badge: 'bg-cyan-500/12 text-cyan-700 dark:text-cyan-400 border-cyan-500/25' },
  { id: 'zinc', label: 'Zinc', dot: 'bg-zinc-500', badge: 'bg-zinc-500/12 text-zinc-700 dark:text-zinc-300 border-zinc-500/25' },
] as const;

export type ProjectColorId = (typeof PROJECT_COLORS)[number]['id'];

export function getProjectColorStyle(color: string) {
  return PROJECT_COLORS.find((c) => c.id === color) ?? PROJECT_COLORS[0];
}

export const ENVIRONMENT_OPTIONS = [
  { id: 'prod', label: 'prod', badge: 'bg-danger-tint/15 text-danger border-danger-tint/25' },
  { id: 'staging', label: 'staging', badge: 'bg-warning-tint/15 text-warning border-warning-tint/25' },
  { id: 'dev', label: 'dev', badge: 'bg-brand-tint/15 text-brand border-brand-tint/25' },
  { id: 'personal', label: 'personal', badge: 'bg-success-tint/15 text-success border-success-tint/25' },
] as const;

export type EnvironmentId = (typeof ENVIRONMENT_OPTIONS)[number]['id'];

export function getEnvironmentStyle(env: string | null | undefined) {
  return ENVIRONMENT_OPTIONS.find((e) => e.id === env) ?? null;
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return date.toLocaleDateString();
}
