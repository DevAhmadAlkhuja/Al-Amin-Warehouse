import { randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MediaChange } from '../../shared/item-workflows';
import { readBoundedFile } from './branding';

type Folder = 'items' | 'connectors';
type StorePhoto = (kind: Folder, change: MediaChange, current: string | null) => string | null;
const urlPrefix = 'data:image/webp;base64,';
const validMediaPath = /^media\/(?:items|connectors)\/[a-zA-Z0-9_-]+\.webp$/;

function decodePhoto(url: string): Buffer {
  const content = url.slice(urlPrefix.length);
  const bytes = Buffer.from(content, 'base64');
  if (!url.startsWith(urlPrefix) || content !== bytes.toString('base64') || bytes.length < 25 ||
      bytes.length > 1_125_000 || bytes.toString('ascii', 0, 4) !== 'RIFF' ||
      bytes.readUInt32LE(4) !== bytes.length - 8 || bytes.toString('ascii', 8, 12) !== 'WEBP') {
    throw new Error('الصورة غير صالحة. أعد اختيارها.');
  }
  let width = 0;
  let height = 0;
  const format = bytes.toString('ascii', 12, 16);
  if (format === 'VP8X' && bytes.length >= 30 && (bytes[20] & 2) === 0) {
    width = bytes.readUIntLE(24, 3) + 1;
    height = bytes.readUIntLE(27, 3) + 1;
  } else if (format === 'VP8 ' && bytes.length >= 30 && bytes.readUIntBE(23, 3) === 0x9d012a) {
    width = bytes.readUInt16LE(26) & 0x3fff;
    height = bytes.readUInt16LE(28) & 0x3fff;
  } else if (format === 'VP8L' && bytes[20] === 0x2f) {
    const encoded = bytes.readUInt32LE(21);
    width = (encoded & 0x3fff) + 1;
    height = ((encoded >>> 14) & 0x3fff) + 1;
  }
  if (!width || !height || width > 1600 || height > 1600) {
    throw new Error('أبعاد الصورة غير مدعومة.');
  }
  return bytes;
}

export function validatePhotoDataUrl(input: unknown): string {
  if (typeof input !== 'string' || input.length > 1_500_023) {
    throw new Error('الصورة غير صالحة. أعد اختيارها.');
  }
  decodePhoto(input);
  return input;
}

export function readMedia(dataDir: string, path: string | null): string | null {
  if (!path || !validMediaPath.test(path)) return null;
  try {
    return urlPrefix + readBoundedFile(join(dataDir, path), 1_125_000).toString('base64');
  } catch {
    return null;
  }
}

export function withMediaTransaction<T>(dataDir: string, operation: (store: StorePhoto) => T): T {
  const written: string[] = [];
  try {
    return operation((kind, change, existing) => {
      if (change.kind === 'keep') return existing;
      if (change.kind === 'remove') return null;
      const image = decodePhoto(change.dataUrl);
      const relative = `media/${kind}/${randomUUID()}.webp`;
      const path = join(dataDir, relative);
      mkdirSync(join(dataDir, 'media', kind), { recursive: true, mode: 0o700 });
      const fd = openSync(path, 'wx', 0o600);
      written.push(path);
      try {
        writeFileSync(fd, image, { flush: true });
      } finally {
        closeSync(fd);
      }
      return relative;
    });
  } catch (error) {
    for (const path of written) {
      try { rmSync(path, { force: true }); } catch { /* Leave an orphan if the filesystem is unavailable. */ }
    }
    throw error;
  }
}

export function discardUnusedMedia(db: import('better-sqlite3').Database, dataDir: string, retired: string[]): void {
  if (!retired.length) return;
  const used = db.prepare(`
    SELECT 1 FROM items WHERE image_path = ?
    UNION ALL SELECT 1 FROM item_connectors WHERE zoom_img_path = ?
    UNION ALL SELECT 1 FROM connectors WHERE male_img_path = ? OR female_img_path = ? LIMIT 1
  `);
  for (const path of new Set(retired)) {
    if (!validMediaPath.test(path)) continue;
    try {
      if (!used.get(path, path, path, path)) rmSync(join(dataDir, path), { force: true });
    } catch { /* The saved data remains usable if an obsolete photo cannot be cleaned up. */ }
  }
}
