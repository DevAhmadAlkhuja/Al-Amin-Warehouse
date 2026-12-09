import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import {
  closeSync, copyFileSync, existsSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync,
  readdirSync, realpathSync, renameSync, rmSync, statSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import Database from 'better-sqlite3';
import { open as openZip, type Entry, type ZipFile } from 'yauzl';
import { ZipFile as ZipWriter } from 'yazl';
import { checkLogoPng } from './branding';
import { validatePhotoDataUrl } from './media';

const dbName = 'inventory.db';
const layoutName = 'config/room_layout.json';
const manifestName = 'manifest.json';
const format = 'al-amin-inventory-backup';
const mb = 1024 * 1024;
const maxBytes = 512 * mb;
const maxEntries = 4096;
const invalid = () => new Error('الملف ليس نسخة جرد صالحة أو يتجاوز الحدود المسموحة.');
type Stamp = { path: string; bytes: number; sha256: string };
type Manifest = { format: typeof format; version: 1; createdAt: string; entries: Stamp[] };

function maximum(name: string): number {
  if (name === manifestName) return mb;
  if (name === dbName) return 128 * mb;
  if (name === layoutName || name === 'media/fonts/Qomra-Regular.woff2') return 2 * mb;
  if (name === 'media/logo.png') return 3 * mb;
  if (/^media\/(?:items|connectors)\/[a-zA-Z0-9_-]{1,120}\.webp$/.test(name)) {
    if (name.endsWith('\n') || /^(?:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])\.webp$/i.test(basename(name))) return 0;
    return 1_125_000;
  }
  return 0;
}

function readSchema(db: Database.Database) {
  return {
    version: db.pragma('user_version', { simple: true }),
    application: db.pragma('application_id', { simple: true }),
    schema: db.prepare(`
      SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name
    `).all() as { type: string; name: string; tbl_name: string; sql: string | null }[],
  };
}

function collectReferencedPhotos(db: Database.Database): string[] {
  return db.prepare(`
    SELECT image_path AS path FROM items WHERE image_path IS NOT NULL
    UNION SELECT zoom_img_path FROM item_connectors WHERE zoom_img_path IS NOT NULL
    UNION SELECT male_img_path FROM connectors WHERE male_img_path IS NOT NULL
    UNION SELECT female_img_path FROM connectors WHERE female_img_path IS NOT NULL
  `).all().map(row => (row as { path: string }).path);
}

function validatePayload(directory: string, schema: ReturnType<typeof readSchema>, listed: Set<string>): void {
  if (!listed.has(dbName) || !listed.has(layoutName)) throw invalid();
  const layout: unknown = JSON.parse(readFileSync(join(directory, layoutName), 'utf8'));
  if (!layout || typeof layout !== 'object' || Array.isArray(layout)) throw invalid();

  for (const path of listed) {
    if (!path.startsWith('media/')) continue;
    const data = readFileSync(join(directory, path));
    if (path === 'media/logo.png') checkLogoPng(data);
    else if (path === 'media/fonts/Qomra-Regular.woff2') {
      if (data.length < 48 || data.toString('ascii', 0, 4) !== 'wOF2') throw invalid();
    } else validatePhotoDataUrl(`data:image/webp;base64,${data.toString('base64')}`);
  }
  const database = new Database(join(directory, dbName), {
    readonly: true, fileMustExist: true, timeout: 500,
  });
  try {
    database.pragma('trusted_schema = OFF');
    const received = readSchema(database);
    const isLegacy = (schema.version === 4 && (received.version === 2 || received.version === 3)) ||
      (schema.version === 3 && received.version === 2);
    const expected = isLegacy
      ? { ...schema, version: received.version, schema: schema.schema.filter(row =>
        row.tbl_name !== 'loan_return_inspections' && (received.version !== 2 || row.tbl_name !== 'item_fault_details')) }
      : schema;
    if (JSON.stringify(received) !== JSON.stringify(expected)) {
      throw new Error('نسخة الجرد من إصدار آخر أو مخطط قاعدة البيانات غير مطابق.');
    }
    const checks = database.pragma('integrity_check') as Record<string, unknown>[];
    if (checks.length !== 1 || Object.values(checks[0])[0] !== 'ok' ||
        database.prepare('SELECT 1 AS problem FROM pragma_foreign_key_check LIMIT 1').get()) throw invalid();
    for (const photo of collectReferencedPhotos(database)) {
      if (typeof photo !== 'string' || !photo.startsWith('media/') || !listed.has(photo)) {
        throw new Error('النسخة لا تتضمن إحدى الصور المرتبطة بالسجلات.');
      }
    }
  } finally {
    database.close();
  }
}

function syncStamp(directory: string, path: string): Stamp {
  const size = statSync(join(directory, path)).size;
  if (size < 1 || size > maximum(path)) throw invalid();
  return { path, bytes: size, sha256: createHash('sha256').update(readFileSync(join(directory, path))).digest('hex') };
}

function copyPayload(dataDirectory: string, stage: string, path: string): void {
  // Check all of the components, not only the final file, so an accidental
  // junction/symlink isn't followed out of the application data directory.
  const components = path.split('/');
  let current = dataDirectory;
  for (const [index, component] of components.entries()) {
    current = join(current, component);
    const stat = lstatSync(current);
    if (stat.isSymbolicLink() || !(index === components.length - 1 ? stat.isFile() : stat.isDirectory())) {
      throw invalid();
    }
    if (index === components.length - 1 && (stat.size < 1 || stat.size > maximum(path))) {
      throw invalid();
    }
  }
  const destination = join(stage, path);
  mkdirSync(dirname(destination), { recursive: true, mode: 0o700 });
  copyFileSync(current, destination);
}

function enumeratePayload(dataDirectory: string): string[] {
  const names = [layoutName];
  for (const optional of ['media/logo.png', 'media/fonts/Qomra-Regular.woff2']) {
    if (existsSync(join(dataDirectory, optional))) names.push(optional);
  }
  for (const folder of ['media/items', 'media/connectors']) {
    const directory = join(dataDirectory, folder);
    if (!existsSync(directory)) continue;
    const stat = lstatSync(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw invalid();
    for (const entry of readdirSync(directory)) {
      const path = `${folder}/${entry}`;
      if (maximum(path)) names.push(path);
      if (names.length >= maxEntries - 1) throw invalid();
    }
  }
  return names;
}

function assertDestinationOutsideData(dataDirectory: string, file: string): void {
  if (basename(file).slice(-4).toLowerCase() !== '.zip') throw invalid();
  const target = join(realpathSync(dirname(file)), basename(file));
  const delta = relative(realpathSync(dataDirectory), target);
  if (!isAbsolute(delta) && delta !== '..' && !delta.startsWith('..' + sep)) {
    throw new Error('احفظ النسخة خارج مجلد بيانات التطبيق.');
  }
}

export async function createBackup(db: Database.Database, dataDirectory: string, file: string, assertAuthorized: () => void = () => {}): Promise<void> {
  assertDestinationOutsideData(dataDirectory, file);
  const stage = mkdtempSync(join(dirname(dataDirectory), '.inventory-backup-'));
  const tempFile = join(dirname(file), `.al-amin-${randomUUID()}.tmp`);
  try {
    const paths = enumeratePayload(dataDirectory);
    // Everything through this synchronous snapshot and copy runs on the main
    // process without allowing another IPC mutation to interleave.
    db.prepare('VACUUM INTO ?').run(join(stage, dbName));
    const entries = [syncStamp(stage, dbName)];
    let bytes = entries[0].bytes;
    for (const path of paths) {
      copyPayload(dataDirectory, stage, path);
      const entry = syncStamp(stage, path);
      bytes += entry.bytes;
      if (bytes > maxBytes) throw invalid();
      entries.push(entry);
    }
    validatePayload(stage, readSchema(db), new Set(entries.map(entry => entry.path)));
    const manifest: Manifest = { format, version: 1, createdAt: new Date().toISOString(), entries };
    const archive = new ZipWriter();
    const writing = pipeline(archive.outputStream, createWriteStream(tempFile, { flags: 'wx', mode: 0o600 }));
    archive.addBuffer(Buffer.from(JSON.stringify(manifest)), manifestName, { mode: 0o100600 });
    // Memory bounded by stream high-water marks; every file was checked above.
    for (const entry of entries) archive.addFile(join(stage, entry.path), entry.path, { mode: 0o100600 });
    archive.end();
    await writing;
    if (statSync(tempFile).size > maxBytes + 4 * mb) throw invalid();
    const fd = openSync(tempFile, 'r+');
    try { fsyncSync(fd); } finally { closeSync(fd); }
    assertAuthorized();
    renameSync(tempFile, file);
  } finally {
    rmSync(stage, { recursive: true, force: true });
    rmSync(tempFile, { force: true });
  }
}

function parseManifest(value: unknown): Manifest {
  if (!value || typeof value !== 'object') throw invalid();
  const { format: actual, version, createdAt, entries } = value as Partial<Manifest>;
  if (actual !== format || version !== 1 || typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt)) ||
      !Array.isArray(entries) || entries.length < 2 || entries.length >= maxEntries) throw invalid();
  const seen = new Set<string>();
  let total = 0;
  for (const entry of entries) {
    if (!entry || typeof entry.path !== 'string' || entry.path === manifestName ||
        typeof entry.bytes !== 'number' || typeof entry.sha256 !== 'string' ||
        !Number.isSafeInteger(entry.bytes) || entry.bytes < 1 || entry.bytes > maximum(entry.path) ||
        !/^[0-9a-f]{64}$/.test(entry.sha256) || seen.has(entry.path.toLowerCase())) throw invalid();
    seen.add(entry.path.toLowerCase());
    total += entry.bytes;
    if (total > maxBytes) throw invalid();
  }
  return { format, version, createdAt, entries };
}

function readArchive(file: string): Promise<ZipFile> {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 1 || stat.size > maxBytes + 4 * mb) throw invalid();
  return new Promise((ok, reject) => {
    openZip(file, { lazyEntries: true, autoClose: false, validateEntrySizes: true, strictFileNames: true },
      (error, zip) => error ? reject(error) : ok(zip));
  });
}

function readEntry(zip: ZipFile, entry: Entry): Promise<Readable> {
  return new Promise((ok, reject) => {
    zip.openReadStream(entry, (error, stream) => error ? reject(error) : ok(stream));
  });
}

function hashBounded(max: number): { count: () => number; sha256: () => string; tap: Transform } {
  const hash = createHash('sha256');
  let bytes = 0;
  const tap = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length;
      if (bytes > max) return callback(invalid());
      hash.update(chunk);
      callback(null, chunk);
    },
  });
  return { tap, count: () => bytes, sha256: () => hash.digest('hex') };
}

async function unpack(file: string, stage: string): Promise<Set<string>> {
  const zip = await readArchive(file);
  try {
    if (zip.entryCount < 3 || zip.entryCount > maxEntries) throw invalid();
    let total = 0;
    const paths = new Set<string>();
    const results = new Map<string, Stamp>();
    await new Promise<void>((ok, fail) => {
      zip.once('error', fail);
      zip.once('end', ok);
      zip.on('entry', (entry: Entry) => {
        void (async () => {
          const path = entry.fileName;
          const nameKey = path.toLowerCase();
          const max = maximum(path);
          const type = (entry.externalFileAttributes >>> 16) & 0o170000;
          if (!max || paths.has(nameKey) || (type !== 0 && type !== 0o100000) ||
              (entry.generalPurposeBitFlag & 1) !== 0 ||
              (entry.compressionMethod !== 0 && entry.compressionMethod !== 8) ||
              !Number.isSafeInteger(entry.uncompressedSize) || entry.uncompressedSize < 1 ||
              entry.uncompressedSize > max) throw invalid();
          paths.add(nameKey);
          total += entry.uncompressedSize;
          if (total > maxBytes + mb) throw invalid();

          const destination = join(stage, path);
          mkdirSync(dirname(destination), { recursive: true, mode: 0o700 });
          const meter = hashBounded(entry.uncompressedSize);
          await pipeline(await readEntry(zip, entry), meter.tap,
            createWriteStream(destination, { flags: 'wx', mode: 0o600 }));
          if (meter.count() !== entry.uncompressedSize) throw invalid();
          results.set(path, { path, bytes: meter.count(), sha256: meter.sha256() });
          zip.readEntry();
        })().catch(fail);
      });
      zip.readEntry();
    });
    if (!results.delete(manifestName)) throw invalid();
    const manifest = parseManifest(JSON.parse(readFileSync(join(stage, manifestName), 'utf8')));
    if (manifest.entries.length !== results.size) throw invalid();
    for (const entry of manifest.entries) {
      const actual = results.get(entry.path);
      if (!actual || actual.bytes !== entry.bytes || actual.sha256 !== entry.sha256) throw invalid();
    }
    rmSync(join(stage, manifestName));
    return new Set(results.keys());
  } finally {
    zip.close();
  }
}

const pendingPath = (dataDirectory: string) => dataDirectory + '.restore-staged';
const safetyPath = (dataDirectory: string) => dataDirectory + '.restore-safety';

export async function stageRestore(db: Database.Database, dataDirectory: string, file: string, assertAuthorized: () => void = () => {}): Promise<void> {
  const temp = mkdtempSync(join(dirname(dataDirectory), '.inventory-restore-'));
  try {
    if (existsSync(pendingPath(dataDirectory)) || existsSync(safetyPath(dataDirectory))) {
      throw new Error('توجد استعادة معلّقة. أعد فتح التطبيق قبل بدء استعادة أخرى.');
    }
    const files = await unpack(file, temp);
    validatePayload(temp, readSchema(db), files);
    assertAuthorized();
    renameSync(temp, pendingPath(dataDirectory));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

/** At startup only. Never swap a directory underneath an open SQLite connection. */
export function openWithPendingRestore(
  dataDirectory: string, openDatabase: () => Database.Database,
  onReverted: () => void = () => {},
): Database.Database {
  const pending = pendingPath(dataDirectory);
  const safety = safetyPath(dataDirectory);
  const archive = (label: string) => dataDirectory + `.${label}.${Date.now()}.${randomUUID()}`;
  function moveAside(source: string, label: string): void {
    renameSync(source, archive(label));
  }

  if (existsSync(safety) && (!existsSync(dataDirectory) || existsSync(pending))) {
    // Interrupted between the two directory renames. Prefer the prior database.
    if (existsSync(dataDirectory)) moveAside(dataDirectory, 'restore-rejected');
    renameSync(safety, dataDirectory);
    if (existsSync(pending)) moveAside(pending, 'restore-interrupted');
    const existing = openDatabase();
    onReverted();
    return existing;
  }
  if (!existsSync(safety) && existsSync(pending)) {
    if (!existsSync(dataDirectory)) {
      moveAside(pending, 'restore-interrupted');
      return openDatabase();
    }
    try {
      renameSync(dataDirectory, safety);
      renameSync(pending, dataDirectory);
    } catch (error) {
      if (existsSync(safety)) renameSync(safety, dataDirectory);
      if (existsSync(pending)) moveAside(pending, 'restore-interrupted');
      console.error('Restoration did not replace application data:', error);
      const existing = openDatabase();
      onReverted();
      return existing;
    }
  }
  if (!existsSync(safety)) return openDatabase();

  let opened: Database.Database;
  try {
    opened = openDatabase();
  } catch (error) {
    console.error('Restored database could not be opened; reverting:', error);
    if (existsSync(dataDirectory)) moveAside(dataDirectory, 'restore-rejected');
    renameSync(safety, dataDirectory);
    const existing = openDatabase();
    onReverted();
    return existing;
  }
  // The old application data (including its prior backups) remains intact.
  try { moveAside(safety, 'before-restore'); } catch (error) {
    console.error('Restoration succeeded; prior data kept in its safety folder:', error);
  }
  return opened;
}
