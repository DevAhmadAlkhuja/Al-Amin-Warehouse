import { existsSync, lstatSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Database } from 'better-sqlite3';
import { createBackup } from './backups';

const oneHour = 60 * 60 * 1000;
const dailyPrefix = 'Al-Amin-Daily-';
const dailyArchive = /^Al-Amin-Daily-\d{4}-\d{2}-\d{2}\.zip$/;
const ownTemp = /^\.al-amin-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.tmp$/;
const limit = 14;

export const dailyBackupDirectory = (dataDirectory: string): string => dataDirectory + '.daily-backups';

function localDay(now: Date): string {
  const part = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${part(now.getMonth() + 1)}-${part(now.getDate())}`;
}

export async function makeDailyBackup(db: Database, dataDirectory: string, now = new Date()): Promise<boolean> {
  const directory = dailyBackupDirectory(dataDirectory);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stat = lstatSync(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Invalid automatic backup directory');
  const target = join(directory, dailyPrefix + localDay(now) + '.zip');
  if (existsSync(target)) return false;

  // Clean stale temporary writes only. A manual export may also be actively
  // writing here, so leave temporary writes from the last 24 hours alone.
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isFile() || !ownTemp.test(entry.name)) continue;
    const temp = join(directory, entry.name);
    if (Date.now() - lstatSync(temp).mtimeMs > 24 * oneHour) rmSync(temp, { force: true });
  }
  await createBackup(db, dataDirectory, target);
  const archives = readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isFile() && dailyArchive.test(entry.name))
    .map(entry => entry.name).sort().reverse();
  // Only prune older automatic ZIPs after successfully adding the new one.
  for (const stale of archives.slice(limit)) rmSync(join(directory, stale), { force: true });
  return true;
}

/** Start only after the application's single-instance lock and database are ready. */
export function startDailyBackups(db: Database, dataDirectory: string): () => void {
  let running = false;
  const tick = async () => {
    if (running || !db.open) return;
    running = true;
    try {
      await makeDailyBackup(db, dataDirectory);
    } catch (error) {
      // Insufficient disk space and removable-drive failures must not stop inventory.
      console.error('Automatic inventory backup failed:', error);
    } finally { running = false; }
  };
  const initial = setTimeout(() => void tick(), 3000);
  const timer = setInterval(() => void tick(), oneHour);
  initial.unref();
  timer.unref();
  return () => { clearTimeout(initial); clearInterval(timer); };
}
