export interface ExportedAccount {
  name: string;
  email: string;
  password: string;
  link: string;
  description: string;
  projects: string[];
  tags: string[];
}

export interface ExportedSecret {
  name: string;
  value: string;
}

function formatEnvValue(value: string): string {
  const needsQuotes =
    value === '' ||
    /[\s"'`#\\]/.test(value) ||
    value.includes('\n') ||
    value.includes('\r');

  if (!needsQuotes) return value;

  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');

  return `"${escaped}"`;
}

export function formatSecretsEnv(secrets: ExportedSecret[]): string {
  return secrets.map((s) => `${s.name}=${formatEnvValue(s.value)}`).join('\n') + (secrets.length > 0 ? '\n' : '');
}

export function formatAccountsJson(accounts: ExportedAccount[]): string {
  return JSON.stringify(accounts, null, 2) + '\n';
}

export function downloadTextFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
