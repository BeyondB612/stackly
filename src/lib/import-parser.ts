import { extractDomain, type EnvironmentId } from '@/lib/utils';

export interface ParsedAccountImport {
  name: string;
  email: string;
  password: string;
  serviceUrl: string;
  description: string;
  environment: EnvironmentId | null;
  tags: string[];
}

export interface ParsedSecretImport {
  name: string;
  value: string;
  description: string;
  environment: EnvironmentId | null;
  tags: string[];
  expiresAt: string | null;
}

export interface ImportRowError {
  row: number;
  message: string;
}

export interface ImportParseResult<T> {
  items: T[];
  errors: ImportRowError[];
}

const VALID_ENVIRONMENTS = new Set<EnvironmentId>(['prod', 'staging', 'dev', 'personal']);
const SECRET_NAME_REGEX = /^[A-Za-z0-9._-]+$/;

function normalizeEnvironment(raw: unknown): EnvironmentId | null {
  if (typeof raw !== 'string') return null;
  const val = raw.trim().toLowerCase();
  if (val === 'production') return 'prod';
  if (val === 'development') return 'dev';
  return VALID_ENVIRONMENTS.has(val as EnvironmentId) ? (val as EnvironmentId) : null;
}

function normalizeTags(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw.map((v) => String(v))
    : typeof raw === 'string'
      ? raw.split(/[,;]/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const tag = item.trim().toLowerCase().replace(/^#/, '');
    if (tag && tag.length <= 32 && !seen.has(tag)) {
      seen.add(tag);
      out.push(tag);
      if (out.length >= 12) break;
    }
  }
  return out;
}

function normalizeServiceUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString().replace(/\/$/, trimmed.endsWith('/') ? '/' : '');
    }
  } catch {
    // invalid URL
  }
  return '';
}

function normalizeExpiresAt(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'never') return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim() !== '') ?? '';
  let inQuotes = false;
  let commas = 0;
  let tabs = 0;
  let semicolons = 0;

  for (let i = 0; i < firstLine.length; i += 1) {
    const ch = firstLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ',') commas += 1;
      else if (ch === '\t') tabs += 1;
      else if (ch === ';') semicolons += 1;
    }
  }

  if (commas === 0 && tabs > 0) return '\t';
  if (commas === 0 && semicolons > 0) return ';';
  return ',';
}

/** RFC-4180 compliant delimited parser supporting commas, tabs, semicolons, quotes, and multiline values. */
export function parseCsvRows(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field);
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) rows.push(row);
  return rows;
}

function getField(record: Record<string, unknown>, keys: string[]): unknown {
  const entries = Object.entries(record);
  for (const key of keys) {
    const match = entries.find(([k]) => k.trim().toLowerCase().replace(/[\s-]+/g, '_') === key);
    if (match && match[1] !== undefined && match[1] !== null && String(match[1]).trim() !== '') {
      return match[1];
    }
  }
  return undefined;
}

const ACCOUNT_HEADER_KEYS = new Set([
  'name',
  'title',
  'service',
  'account',
  'label',
  'email',
  'username',
  'login',
  'login_username',
  'user',
  'account_email',
  'password',
  'login_password',
  'pass',
  'secret',
  'link',
  'url',
  'serviceurl',
  'service_url',
  'website',
  'login_uri',
  'uri',
]);

function parseAccountRecord(
  record: Record<string, unknown>,
  rowNumber: number,
): { item?: ParsedAccountImport; error?: ImportRowError } {
  const rawEmail = getField(record, [
    'email',
    'username',
    'login',
    'login_username',
    'user',
    'account_email',
  ]);
  const rawPassword = getField(record, ['password', 'login_password', 'pass', 'secret']);
  const rawUrl = getField(record, [
    'link',
    'url',
    'serviceurl',
    'service_url',
    'website',
    'login_uri',
    'uri',
  ]);
  const rawName = getField(record, ['name', 'title', 'service', 'account', 'label']);
  const rawDesc = getField(record, ['description', 'notes', 'note', 'extra', 'comment']);
  const rawEnv = getField(record, ['environment', 'env']);
  const rawTags = getField(record, ['tags', 'tag']);

  const email = rawEmail !== undefined ? String(rawEmail).trim() : '';
  const password = rawPassword !== undefined ? String(rawPassword) : '';
  const serviceUrl = normalizeServiceUrl(rawUrl);
  const explicitName = rawName !== undefined ? String(rawName).trim() : '';

  if (!explicitName && !email && !password && !serviceUrl) {
    return {};
  }

  const name = explicitName || (serviceUrl ? extractDomain(serviceUrl) : '') || email || 'Untitled';

  if (!email) {
    return { error: { row: rowNumber, message: `"${name}": missing email` } };
  }
  if (!password) {
    return { error: { row: rowNumber, message: `"${name}": missing password` } };
  }

  return {
    item: {
      name: name.slice(0, 120),
      email: email.slice(0, 255),
      password,
      serviceUrl: serviceUrl.slice(0, 2048),
      description: rawDesc !== undefined ? String(rawDesc).trim().slice(0, 2000) : '',
      environment: normalizeEnvironment(rawEnv),
      tags: normalizeTags(rawTags),
    },
  };
}

export function parseAccountsFile(
  content: string,
  filename: string,
): ImportParseResult<ParsedAccountImport> {
  const trimmed = content.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { items: [], errors: [{ row: 1, message: 'File is empty' }] };
  }

  const ext = filename.toLowerCase().split('.').pop() ?? '';
  const looksJson = ext === 'json' || trimmed.startsWith('[') || trimmed.startsWith('{');

  if (looksJson) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object'
          ? ((parsed as Record<string, unknown>).accounts ??
            (parsed as Record<string, unknown>).items)
          : null;

      if (!Array.isArray(list)) {
        return {
          items: [],
          errors: [
            {
              row: 1,
              message: 'JSON must be an array of accounts or an object with an "accounts" array',
            },
          ],
        };
      }

      const items: ParsedAccountImport[] = [];
      const errors: ImportRowError[] = [];
      list.forEach((entry, idx) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
          errors.push({ row: idx + 1, message: 'Entry must be a JSON object' });
          return;
        }
        const res = parseAccountRecord(entry as Record<string, unknown>, idx + 1);
        if (res.item) items.push(res.item);
        if (res.error) errors.push(res.error);
      });
      return { items, errors };
    } catch {
      return { items: [], errors: [{ row: 1, message: 'Invalid JSON syntax' }] };
    }
  }

  // CSV / TSV (with or without header row)
  const rows = parseCsvRows(trimmed);
  if (rows.length === 0) {
    return { items: [], errors: [{ row: 1, message: 'File is empty' }] };
  }

  const firstRowNormalized = rows[0].map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  const hasHeader = firstRowNormalized.some((h) => ACCOUNT_HEADER_KEYS.has(h));
  const headers = hasHeader ? rows[0].map((h) => h.trim()) : ['name', 'email', 'password', 'link'];
  const startIndex = hasHeader ? 1 : 0;

  if (rows.length <= startIndex) {
    return {
      items: [],
      errors: [{ row: 1, message: 'File contains no data rows' }],
    };
  }

  const items: ParsedAccountImport[] = [];
  const errors: ImportRowError[] = [];

  for (let i = startIndex; i < rows.length; i += 1) {
    const record: Record<string, unknown> = {};
    headers.forEach((header, colIdx) => {
      if (header) record[header] = rows[i][colIdx] ?? '';
    });
    const res = parseAccountRecord(record, i + 1);
    if (res.item) items.push(res.item);
    if (res.error) errors.push(res.error);
  }

  return { items, errors };
}

function parseSecretRecord(
  record: Record<string, unknown>,
  rowNumber: number,
): { item?: ParsedSecretImport; error?: ImportRowError } {
  const rawName = getField(record, ['name', 'key', 'secret_name']);
  const rawValue = getField(record, ['value', 'secret', 'secret_value']);
  const rawDesc = getField(record, ['description', 'notes', 'note', 'comment']);
  const rawEnv = getField(record, ['environment', 'env']);
  const rawTags = getField(record, ['tags', 'tag']);
  const rawExpires = getField(record, ['expiration', 'expiresat', 'expires_at', 'expires']);

  const name = rawName !== undefined ? String(rawName).trim() : '';
  const value = rawValue !== undefined ? String(rawValue) : '';

  if (!name) {
    return { error: { row: rowNumber, message: 'Missing secret name' } };
  }
  if (name.length > 128 || !SECRET_NAME_REGEX.test(name)) {
    return {
      error: {
        row: rowNumber,
        message: `"${name}": name may only contain letters, numbers, dots, underscores, and hyphens`,
      },
    };
  }
  if (!value) {
    return { error: { row: rowNumber, message: `"${name}": missing secret value` } };
  }

  return {
    item: {
      name,
      value,
      description: rawDesc !== undefined ? String(rawDesc).trim().slice(0, 2000) : '',
      environment: normalizeEnvironment(rawEnv),
      tags: normalizeTags(rawTags),
      expiresAt: normalizeExpiresAt(rawExpires),
    },
  };
}

function parseEnvContent(content: string): ImportParseResult<ParsedSecretImport> {
  const lines = content.split(/\r?\n/);
  const items: ParsedSecretImport[] = [];
  const errors: ImportRowError[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i].trim();
    if (!rawLine || rawLine.startsWith('#')) continue;

    const line = rawLine.startsWith('export ') ? rawLine.slice(7).trim() : rawLine;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) {
      errors.push({ row: i + 1, message: 'Expected KEY=VALUE format' });
      continue;
    }

    const name = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      const quote = value[0];
      value = value.slice(1, -1);
      if (quote === '"') {
        value = value
          .replace(/\\n/g, '\n')
          .replace(/\\r/g, '\r')
          .replace(/\\t/g, '\t')
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, '\\');
      }
    } else {
      const commentIdx = value.indexOf(' #');
      if (commentIdx !== -1) {
        value = value.slice(0, commentIdx).trim();
      }
    }

    const res = parseSecretRecord({ name, value }, i + 1);
    if (res.item) items.push(res.item);
    if (res.error) errors.push(res.error);
  }

  return { items, errors };
}

export function parseSecretsFile(
  content: string,
  filename: string,
): ImportParseResult<ParsedSecretImport> {
  const trimmed = content.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { items: [], errors: [{ row: 1, message: 'File is empty' }] };
  }

  const lowerName = filename.toLowerCase();
  const ext = lowerName.includes('.') ? lowerName.split('.').pop() ?? '' : '';
  const looksJson = ext === 'json' || trimmed.startsWith('[') || trimmed.startsWith('{');

  if (looksJson) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const items: ParsedSecretImport[] = [];
      const errors: ImportRowError[] = [];

      if (Array.isArray(parsed)) {
        parsed.forEach((entry, idx) => {
          if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
            errors.push({ row: idx + 1, message: 'Entry must be a JSON object' });
            return;
          }
          const res = parseSecretRecord(entry as Record<string, unknown>, idx + 1);
          if (res.item) items.push(res.item);
          if (res.error) errors.push(res.error);
        });
        return { items, errors };
      }

      if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj.secrets)) {
          obj.secrets.forEach((entry, idx) => {
            if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
              errors.push({ row: idx + 1, message: 'Entry must be a JSON object' });
              return;
            }
            const res = parseSecretRecord(entry as Record<string, unknown>, idx + 1);
            if (res.item) items.push(res.item);
            if (res.error) errors.push(res.error);
          });
          return { items, errors };
        }

        // Plain key-value JSON map: { "API_KEY": "value" }
        Object.entries(obj).forEach(([key, val], idx) => {
          const res = parseSecretRecord(
            { name: key, value: typeof val === 'string' ? val : JSON.stringify(val) },
            idx + 1,
          );
          if (res.item) items.push(res.item);
          if (res.error) errors.push(res.error);
        });
        return { items, errors };
      }

      return { items: [], errors: [{ row: 1, message: 'Unsupported JSON format' }] };
    } catch {
      return { items: [], errors: [{ row: 1, message: 'Invalid JSON syntax' }] };
    }
  }

  if (ext === 'csv') {
    const rows = parseCsvRows(trimmed);
    if (rows.length < 2) {
      return {
        items: [],
        errors: [{ row: 1, message: 'CSV must include a header row and at least one data row' }],
      };
    }

    const headers = rows[0].map((h) => h.trim());
    const items: ParsedSecretImport[] = [];
    const errors: ImportRowError[] = [];

    for (let i = 1; i < rows.length; i += 1) {
      const record: Record<string, unknown> = {};
      headers.forEach((header, colIdx) => {
        if (header) record[header] = rows[i][colIdx] ?? '';
      });
      const res = parseSecretRecord(record, i + 1);
      if (res.item) items.push(res.item);
      if (res.error) errors.push(res.error);
    }
    return { items, errors };
  }

  // Default to .env format (.env, .env.local, .txt, etc.)
  return parseEnvContent(trimmed);
}
