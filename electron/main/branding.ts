import { closeSync, fstatSync, mkdirSync, openSync, readSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Branding } from '../../shared/inventory';

export const logoLimit = 3 * 1024 * 1024;
const pngMagic = Buffer.from('89504e470d0a1a0a', 'hex');

export function readBoundedFile(path: string, limit: number): Buffer {
  const fd = openSync(path, 'r');
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size < 1 || stat.size > limit) throw new Error('حجم الملف غير مدعوم.');
    const data = Buffer.alloc(stat.size);
    for (let offset = 0; offset < data.length;) {
      const bytes = readSync(fd, data, offset, data.length - offset, offset);
      if (!bytes) throw new Error('تعذّرت قراءة الملف كاملاً.');
      offset += bytes;
    }
    return data;
  } finally {
    closeSync(fd);
  }
}

export function checkLogoPng(data: Buffer): void {
  if (data.length < 33 || data.length > logoLimit || !data.subarray(0, 8).equals(pngMagic) ||
      data.readUInt32BE(8) !== 13 || data.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('اختر شعاراً بصيغة PNG بحجم ٣ ميغابايت أو أقل.');
  }
  const width = data.readUInt32BE(16);
  const height = data.readUInt32BE(20);
  if (width < 1 || height < 1 || width > 2048 || height > 2048) {
    throw new Error('أبعاد شعار PNG يجب ألا تتجاوز ٢٠٤٨ × ٢٠٤٨.');
  }
}

function readMedia(path: string, limit: number, mime: string, validate: (data: Buffer) => void): string | null {
  try {
    const data = readBoundedFile(path, limit);
    validate(data);
    return `data:${mime};base64,${data.toString('base64')}`;
  } catch {
    return null;
  }
}

export function readBranding(dataDir: string): Branding {
  return {
    logoUrl: readMedia(join(dataDir, 'media', 'logo.png'), logoLimit, 'image/png', checkLogoPng),
    fontUrl: readMedia(join(dataDir, 'media', 'fonts', 'Qomra-Regular.woff2'), 2 * 1024 * 1024,
      'font/woff2', (data) => {
        if (data.length < 48 || data.toString('ascii', 0, 4) !== 'wOF2') throw new Error('Invalid WOFF2');
      }),
  };
}

export function saveLogoPng(dataDir: string, png: Buffer): Branding {
  checkLogoPng(png);
  mkdirSync(join(dataDir, 'media'), { recursive: true, mode: 0o700 });
  const path = join(dataDir, 'media', 'logo.png');
  const temp = path + '.tmp';
  try {
    writeFileSync(temp, png, { mode: 0o600, flush: true });
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
  return readBranding(dataDir);
}
