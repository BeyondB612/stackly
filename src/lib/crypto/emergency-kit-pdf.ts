export interface EmergencyKitPdfInput {
  email: string;
  recoveryCode: string;
  serverUrl: string;
  createdAt: string;
}

function escapePdfText(value: string): string {
  // Restrict to printable ASCII and escape PDF string literals
  const ascii = value.replace(/[^\x20-\x7E]/g, '?');
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function formatDateReadable(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Generates a standards-compliant, zero-dependency, 100% client-side PDF 1.4
 * Emergency Kit (A4: 595 x 842 pt) modeled after 1Password's Emergency Kit.
 */
export function buildEmergencyKitPdfBytes(input: EmergencyKitPdfInput): Uint8Array {
  const ops: string[] = [];

  const drawText = (
    font: 'F1' | 'F2' | 'F3',
    size: number,
    x: number,
    y: number,
    text: string,
    rgb: [number, number, number] = [0.09, 0.09, 0.11],
  ) => {
    ops.push(
      `BT /${font} ${size} Tf ${rgb[0]} ${rgb[1]} ${rgb[2]} rg 1 0 0 1 ${x} ${y} Tm (${escapePdfText(text)}) Tj ET`,
    );
  };

  const drawRect = (
    x: number,
    y: number,
    w: number,
    h: number,
    opts: {
      fill?: [number, number, number];
      stroke?: [number, number, number];
      lineWidth?: number;
    },
  ) => {
    ops.push('q');
    if (opts.lineWidth) ops.push(`${opts.lineWidth} w`);
    if (opts.fill) ops.push(`${opts.fill[0]} ${opts.fill[1]} ${opts.fill[2]} rg`);
    if (opts.stroke) ops.push(`${opts.stroke[0]} ${opts.stroke[1]} ${opts.stroke[2]} RG`);
    ops.push(`${x} ${y} ${w} ${h} re ${opts.fill && opts.stroke ? 'B' : opts.fill ? 'f' : 'S'}`);
    ops.push('Q');
  };

  const drawLine = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    rgb: [number, number, number] = [0.85, 0.85, 0.88],
    lineWidth = 0.75,
  ) => {
    ops.push(
      `q ${lineWidth} w ${rgb[0]} ${rgb[1]} ${rgb[2]} RG ${x1} ${y1} m ${x2} ${y2} l S Q`,
    );
  };

  // Top header banner (dark workbench style)
  drawRect(0, 742, 595, 100, { fill: [0.06, 0.07, 0.09] });
  drawRect(44, 780, 26, 26, { fill: [0.08, 0.36, 0.99] });
  drawText('F2', 14, 52, 788, 'S', [1, 1, 1]);
  drawText('F2', 20, 82, 790, 'Stackly Emergency Kit', [0.98, 0.98, 0.99]);
  drawText(
    'F1',
    10,
    82,
    772,
    'Zero-Knowledge Vault Recovery Document  -  Keep Private & Store Safely Offline',
    [0.65, 0.68, 0.74],
  );

  // Warning callout box
  drawRect(44, 670, 507, 52, {
    fill: [0.99, 0.96, 0.91],
    stroke: [0.91, 0.65, 0.2],
    lineWidth: 0.9,
  });
  drawText('F2', 10, 58, 704, 'IMPORTANT: Store this document in a safe place', [0.58, 0.34, 0.04]);
  drawText(
    'F1',
    9.5,
    58,
    688,
    'Stackly never stores your Master Passphrase or Recovery Code. If you forget your passphrase,',
    [0.35, 0.24, 0.08],
  );
  drawText(
    'F1',
    9.5,
    58,
    676,
    'this 24-character Recovery Code is the ONLY way to recover your encrypted dev accounts.',
    [0.35, 0.24, 0.08],
  );

  // Account Details section
  drawText('F2', 10, 44, 642, 'ACCOUNT DETAILS', [0.42, 0.44, 0.49]);
  drawLine(44, 636, 551, 636);

  drawText('F2', 9.5, 44, 616, 'Account Email:', [0.35, 0.37, 0.42]);
  drawText('F3', 10, 165, 616, input.email);

  drawText('F2', 9.5, 44, 594, 'Sign-In / Server URL:', [0.35, 0.37, 0.42]);
  drawText('F3', 9.5, 165, 594, input.serverUrl);

  drawText('F2', 9.5, 44, 572, 'Kit Generated:', [0.35, 0.37, 0.42]);
  drawText('F1', 9.5, 165, 572, formatDateReadable(input.createdAt));

  // 24-Character Recovery Code box
  drawText('F2', 10, 44, 518, '24-CHARACTER RECOVERY CODE', [0.42, 0.44, 0.49]);
  drawRect(44, 434, 507, 76, {
    fill: [0.95, 0.97, 1.0],
    stroke: [0.08, 0.36, 0.99],
    lineWidth: 1.4,
  });
  drawText('F3', 18, 66, 474, input.recoveryCode, [0.06, 0.14, 0.36]);
  drawText(
    'F1',
    8.5,
    66,
    450,
    '120-bit cryptographic recovery secret  -  Case-insensitive, dashes optional when entering',
    [0.34, 0.4, 0.52],
  );

  // Master Passphrase write-in box (1Password Emergency Kit style)
  drawText('F2', 10, 44, 398, 'MASTER PASSPHRASE (OPTIONAL - WRITE BY HAND AFTER PRINTING)', [
    0.42, 0.44, 0.49,
  ]);
  drawRect(44, 326, 507, 64, {
    fill: [0.98, 0.98, 0.99],
    stroke: [0.78, 0.8, 0.84],
    lineWidth: 1,
  });
  drawLine(62, 348, 533, 348, [0.72, 0.74, 0.78], 0.8);
  drawText(
    'F1',
    8.5,
    62,
    334,
    'Never type your passphrase into an unencrypted file. Write it down only if storing this sheet physically.',
    [0.45, 0.47, 0.52],
  );

  // Recovery instructions
  drawText('F2', 10, 44, 288, 'HOW TO RECOVER YOUR VAULT', [0.42, 0.44, 0.49]);
  drawLine(44, 282, 551, 282);

  const steps = [
    `1. Open ${input.serverUrl.replace(/\/+$/, '')}/recover in your browser (or click "Forgot master passphrase?" on the sign-in page).`,
    '2. Enter your Account Email and the 24-character Recovery Code printed above.',
    '3. Choose a new Master Passphrase (at least 12 characters). Your browser unwraps your 256-bit Vault Key locally and re-locks it under your new passphrase.',
    '4. All existing encrypted developer resource accounts remain intact and decryptable.',
    '5. Optional: Rotate your Recovery Code in Stackly Workbench > Emergency Kit after recovery.',
  ];

  let cursorY = 262;
  for (const step of steps) {
    const wrapped = wrapText(step, 92);
    for (const line of wrapped) {
      drawText('F1', 9.5, 44, cursorY, line, [0.2, 0.22, 0.26]);
      cursorY -= 14;
    }
    cursorY -= 4;
  }

  // Footer
  drawLine(44, 62, 551, 62, [0.85, 0.85, 0.88], 0.75);
  drawText(
    'F1',
    8.5,
    44,
    46,
    'Generated 100% locally in your browser by Stackly  -  Never transmitted to any server.',
    [0.48, 0.5, 0.55],
  );

  const contentStream = ops.join('\n') + '\n';

  // Assemble PDF 1.4 objects with exact byte offsets
  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R >> >> /Contents 7 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>\nendobj\n',
    `7 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`,
  ];

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteOffset = 0;

  const push = (str: string) => {
    const bytes = encoder.encode(str);
    chunks.push(bytes);
    byteOffset += bytes.byteLength;
  };

  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  for (const obj of objects) {
    offsets.push(byteOffset);
    push(obj);
  }

  const xrefOffset = byteOffset;
  push(`xref\n0 ${objects.length + 1}\n`);
  push('0000000000 65535 f \n');
  for (let i = 1; i <= objects.length; i += 1) {
    push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }

  push(
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  const totalLength = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const result = new Uint8Array(totalLength);
  let pos = 0;
  for (const chunk of chunks) {
    result.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return result;
}

export function downloadEmergencyKitPdf(input: EmergencyKitPdfInput): void {
  const bytes = buildEmergencyKitPdfBytes(input);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const safeEmail = input.email.replace(/[^a-zA-Z0-9._-]+/g, '_');
  const link = document.createElement('a');
  link.href = url;
  link.download = `Stackly-Emergency-Kit-${safeEmail}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
