-- ============================================================================
-- نظام «جرد تقنية المعلومات» — مديرية الأنشطة الرياضية والثقافية
-- SQLite Schema (WAL Mode + FTS5 Arabic Search + 3D Room Layout + Audit Trail)
-- ============================================================================

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  full_name     TEXT NOT NULL,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin', 'technician', 'viewer')),
  is_active     INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS locations (
  id            TEXT PRIMARY KEY,
  parent_id     TEXT REFERENCES locations(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  unit_type     TEXT NOT NULL CHECK (unit_type IN (
                  'room', 'cabinet_glass', 'cabinet_closed', 'server_rack',
                  'drawers', 'devices_zone', 'cables_zone', 'shelf', 'drawer', 'box', 'top_surface', 'wall_feature'
                )),
  geometry_json TEXT,
  note          TEXT,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_locations_parent ON locations(parent_id);

CREATE TABLE IF NOT EXISTS connectors (
  id              TEXT PRIMARY KEY,
  name_ar         TEXT NOT NULL,
  name_en         TEXT,
  category        TEXT NOT NULL CHECK (category IN (
                    'video', 'usb_data', 'audio_stage', 'network_fiber',
                    'rf_cctv', 'power', 'legacy_internal', 'other'
                  )),
  aliases_text    TEXT DEFAULT '',
  has_male        INTEGER NOT NULL DEFAULT 1,
  has_female      INTEGER NOT NULL DEFAULT 1,
  male_img_path   TEXT,
  female_img_path TEXT,
  is_favorite     INTEGER NOT NULL DEFAULT 0,
  is_custom       INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_connectors_category ON connectors(category);

CREATE TABLE IF NOT EXISTS items (
  id                TEXT PRIMARY KEY,
  inventory_code    TEXT NOT NULL UNIQUE,
  item_type         TEXT NOT NULL CHECK (item_type IN ('cable', 'adapter', 'device', 'consumable')),
  name              TEXT NOT NULL,
  status            TEXT NOT NULL CHECK (status IN ('working', 'needs_check', 'faulty')) DEFAULT 'working',
  quantity          INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  min_quantity      INTEGER DEFAULT 0,
  location_id       TEXT REFERENCES locations(id) ON DELETE SET NULL,
  length_m          REAL,
  standard          TEXT,
  signal_direction  TEXT CHECK (signal_direction IN ('bidirectional', 'unidirectional') OR signal_direction IS NULL),
  signal_note       TEXT,
  conversion_type   TEXT CHECK (conversion_type IN ('passive', 'active') OR conversion_type IS NULL),
  max_spec          TEXT,
  brand             TEXT,
  model             TEXT,
  version_gen       TEXT,
  form_factor       TEXT,
  serial_number     TEXT,
  asset_number      TEXT,
  description       TEXT,
  extra_specs_json  TEXT,
  image_path        TEXT,
  notes             TEXT,
  last_checked_at   TEXT,
  is_archived       INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_items_type_status ON items(item_type, status) WHERE is_archived = 0;
CREATE INDEX IF NOT EXISTS idx_items_location ON items(location_id) WHERE is_archived = 0;
CREATE INDEX IF NOT EXISTS idx_items_length ON items(length_m) WHERE item_type = 'cable' AND is_archived = 0;

CREATE TABLE IF NOT EXISTS item_connectors (
  id            TEXT PRIMARY KEY,
  item_id       TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  connector_id  TEXT NOT NULL REFERENCES connectors(id) ON DELETE RESTRICT,
  gender        TEXT NOT NULL CHECK (gender IN ('male', 'female')),
  side          TEXT NOT NULL CHECK (side IN ('A', 'B')),
  end_quantity  INTEGER NOT NULL DEFAULT 1 CHECK (end_quantity >= 1),
  zoom_img_path TEXT
);
CREATE INDEX IF NOT EXISTS idx_item_conn_lookup ON item_connectors(connector_id, gender, item_id);
CREATE INDEX IF NOT EXISTS idx_item_conn_item ON item_connectors(item_id);

CREATE VIRTUAL TABLE IF NOT EXISTS items_fts USING fts5(
  item_id UNINDEXED,
  inventory_code,
  normalized_name,
  normalized_notes,
  connector_keywords
);

CREATE TABLE IF NOT EXISTS loans (
  id               TEXT PRIMARY KEY,
  item_id          TEXT NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  quantity         INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  borrower_name    TEXT NOT NULL,
  destination      TEXT NOT NULL,
  checked_out_at   TEXT NOT NULL DEFAULT (datetime('now')),
  expected_return  TEXT,
  returned_at      TEXT,
  return_condition TEXT CHECK (return_condition IN ('working', 'needs_check', 'faulty') OR return_condition IS NULL),
  notes            TEXT,
  created_by       TEXT REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_loans_active ON loans(item_id) WHERE returned_at IS NULL;

CREATE TABLE IF NOT EXISTS audit_logs (
  id          TEXT PRIMARY KEY,
  user_id     TEXT REFERENCES users(id),
  entity_type TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  action      TEXT NOT NULL,
  diff_json   TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id, created_at DESC);

INSERT OR IGNORE INTO locations (id, parent_id, name, unit_type, geometry_json, sort_order) VALUES
  ('sample_room', NULL, 'غرفة جرد تجريبية', 'room', '{"widthMeters":5.5,"depthMeters":4.4}', 1),
  ('sample_cabinet', 'sample_room', 'خزانة التجربة', 'cabinet_closed', '{"x":75,"y":12,"w":155,"h":72,"wall":"back_left"}', 2),
  ('sample_cabinet_1', 'sample_cabinet', 'رف 1', 'shelf', NULL, 1),
  ('sample_cabinet_2', 'sample_cabinet', 'رف 2', 'shelf', NULL, 2),
  ('sample_cabinet_3', 'sample_cabinet', 'رف 3', 'shelf', NULL, 3),
  ('sample_cabinet_4', 'sample_cabinet', 'رف 4', 'shelf', NULL, 4),
  ('sample_cabinet_5', 'sample_cabinet', 'رف 5', 'shelf', NULL, 5),
  ('sample_shelf_unit', 'sample_room', 'وحدة الرفوف', 'cabinet_glass', '{"x":265,"y":22,"w":126,"h":124,"wall":"back_left"}', 3),
  ('sample_shelf_unit_1', 'sample_shelf_unit', 'رف 1', 'shelf', NULL, 1),
  ('sample_shelf_unit_2', 'sample_shelf_unit', 'رف 2', 'shelf', NULL, 2),
  ('sample_shelf_unit_3', 'sample_shelf_unit', 'رف 3', 'shelf', NULL, 3),
  ('sample_shelf_unit_4', 'sample_shelf_unit', 'رف 4', 'shelf', NULL, 4),
  ('sample_shelf_unit_5', 'sample_shelf_unit', 'رف 5', 'shelf', NULL, 5),
  ('sample_drawers', 'sample_room', 'وحدة الأدراج', 'drawers', '{"x":435,"y":205,"w":103,"h":105,"wall":"back_right_corner"}', 4),
  ('sample_drawers_1', 'sample_drawers', 'درج 1', 'drawer', NULL, 1),
  ('sample_drawers_2', 'sample_drawers', 'درج 2', 'drawer', NULL, 2),
  ('sample_drawers_3', 'sample_drawers', 'درج 3', 'drawer', NULL, 3),
  ('sample_drawers_4', 'sample_drawers', 'درج 4', 'drawer', NULL, 4);
