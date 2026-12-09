import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { normalizeArabic } from '../../src/utils/arabicNormalize';
import { registerActor } from './accounts';
import { connectorCategories } from '../../shared/ipc';

export interface Seeds {
  schema: string;
  searchMigration: string;
  connectorCatalog: string;
  roomLayout: string;
  loansAuditMigration?: string;
}

const databaseVersion = 4;

const itemFaultMigration = `
  CREATE TABLE item_fault_details (
    item_id TEXT PRIMARY KEY NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    description TEXT NOT NULL CHECK(length(trim(description)) BETWEEN 1 AND 1200)
  ) WITHOUT ROWID;
`;

const loanInspectionMigration = `
  CREATE TABLE loan_return_inspections (
    loan_id TEXT PRIMARY KEY NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
    description TEXT NOT NULL CHECK(length(trim(description)) BETWEEN 1 AND 1200),
    target_item_id TEXT REFERENCES items(id) ON DELETE SET NULL,
    target_code TEXT CHECK(target_code IS NULL OR length(target_code) BETWEEN 1 AND 64),
    CHECK(target_item_id IS NULL OR target_code IS NOT NULL)
  ) WITHOUT ROWID;
`;

function seedConnectors(db: Database.Database, source: string): void {
  const catalog: unknown = JSON.parse(source);
  if (!Array.isArray(catalog) || catalog.length === 0) {
    throw new Error('Invalid connector seed catalog.');
  }

  const insert = db.prepare(`
    INSERT INTO connectors (id, name_ar, name_en, category, aliases_text, is_favorite, has_male, has_female)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING
  `);
  const seen = new Set<string>();

  for (const raw of catalog as unknown[]) {
    if (typeof raw !== 'object' || raw === null) {
      throw new Error('Invalid connector seed entry.');
    }

    const record = raw as Record<string, unknown>;
    const { id, name_ar, name_en, category, aliases, is_favorite, has_male = true, has_female = true } = record;
    if (
      typeof id !== 'string' || id.length === 0 || seen.has(id) ||
      typeof name_ar !== 'string' || name_ar.trim().length === 0 ||
      typeof name_en !== 'string' || !connectorCategories.some((value) => value === category) ||
      typeof aliases !== 'string' || typeof has_male !== 'boolean' || typeof has_female !== 'boolean' ||
      (!has_male && !has_female) || (is_favorite !== undefined && typeof is_favorite !== 'boolean')
    ) {
      throw new Error('Invalid or duplicate connector seed entry.');
    }

    seen.add(id);
    insert.run(id, name_ar, name_en, category, aliases, Number(is_favorite === true), Number(has_male), Number(has_female));
  }
}

function ensureDataFolders(dataDirectory: string, roomLayout: string): void {
  mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
  for (const folder of ['config', 'media/connectors', 'media/items', 'media/fonts', 'backups']) {
    mkdirSync(join(dataDirectory, folder), { recursive: true, mode: 0o700 });
  }

  const layoutPath = join(dataDirectory, 'config', 'room_layout.json');
  if (!existsSync(layoutPath)) {
    const temporaryPath = layoutPath + '.tmp';
    try {
      writeFileSync(temporaryPath, roomLayout, { encoding: 'utf8', mode: 0o600, flush: true });
      renameSync(temporaryPath, layoutPath);
    } finally {
      rmSync(temporaryPath, { force: true });
    }
  }
}

export function initializeDatabase(dataDirectory: string, seeds: Seeds): Database.Database {
  ensureDataFolders(dataDirectory, seeds.roomLayout);
  const db = new Database(join(dataDirectory, 'inventory.db'), { timeout: 5000 });

  try {
    const journalMode = db.pragma('journal_mode = WAL', { simple: true });
    if (journalMode !== 'wal') {
      throw new Error('SQLite could not enable WAL on the data directory.');
    }
    db.pragma('foreign_keys = ON');
    registerActor(db);
    // SQLite fires delete triggers for replaced rows only with recursive triggers enabled.
    db.pragma('recursive_triggers = ON');
    db.function('arabic_normalize', { deterministic: true }, (value: string | null) =>
      normalizeArabic(value ?? ''),
    );

    db.transaction(() => {
      const installedVersion = db.pragma('user_version', { simple: true });
      if (installedVersion === databaseVersion) {
        return;
      }
      if (installedVersion !== 0 && installedVersion !== 1 && installedVersion !== 2 && installedVersion !== 3) {
        throw new Error(`Unsupported SQLite schema version: ${installedVersion}`);
      }
      let currentVersion = installedVersion;

      if (currentVersion === 0) {
        db.exec(seeds.schema);
        seedConnectors(db, seeds.connectorCatalog);
        db.exec(seeds.searchMigration);
        db.pragma('user_version = 1');
        currentVersion = 1;
      }
      if (currentVersion < 2 && seeds.loansAuditMigration) {
        db.exec(seeds.loansAuditMigration);
        db.pragma('user_version = 2');
        currentVersion = 2;
      }
      if (currentVersion === 2) {
        db.exec(itemFaultMigration);
        seedConnectors(db, seeds.connectorCatalog);
        db.pragma('user_version = 3');
        currentVersion = 3;
      }
      if (currentVersion === 3) {
        db.exec(loanInspectionMigration);
        db.pragma('user_version = 4');
      }
    }).immediate();

    // Preparing MATCH verifies that the installed SQLite has a usable FTS5 index.
    db.prepare('SELECT rowid FROM items_fts WHERE items_fts MATCH ? LIMIT 1').get('"inventory"');
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
