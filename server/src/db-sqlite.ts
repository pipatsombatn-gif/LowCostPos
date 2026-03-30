import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import type { Db, DbClient, QueryResult } from './dbTypes.js';
import { pgSqlToSqlite } from './sqlAdapter.js';

const SQLITE_DDL = `
CREATE TABLE IF NOT EXISTS pos_users (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS pos_tables (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'available',
  capacity INTEGER NOT NULL,
  zone TEXT DEFAULT 'indoor',
  layout_x REAL DEFAULT 50,
  layout_y REAL DEFAULT 50,
  floor INTEGER DEFAULT 2,
  current_order_id TEXT
);

CREATE TABLE IF NOT EXISTS pos_orders (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  table_id TEXT,
  table_name TEXT,
  status TEXT NOT NULL,
  items TEXT NOT NULL DEFAULT '[]',
  subtotal REAL NOT NULL DEFAULT 0,
  discount REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0,
  payment_method TEXT,
  is_member INTEGER DEFAULT 0,
  promotion_applied TEXT,
  cash_received REAL,
  order_channel TEXT NOT NULL DEFAULT 'dine_in',
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (table_id) REFERENCES pos_tables(id)
);

CREATE TABLE IF NOT EXISTS pos_menu (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  name TEXT NOT NULL,
  price REAL NOT NULL,
  category TEXT NOT NULL,
  options TEXT,
  image_url TEXT
);

CREATE TABLE IF NOT EXISTS pos_promotions (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  value REAL NOT NULL,
  active INTEGER DEFAULT 1,
  member_only INTEGER DEFAULT 0,
  time_windows TEXT,
  days_of_week TEXT
);

CREATE TABLE IF NOT EXISTS pos_floor_zones (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  floor INTEGER NOT NULL DEFAULT 2,
  label TEXT NOT NULL,
  x REAL NOT NULL,
  y REAL NOT NULL,
  width REAL NOT NULL,
  height REAL NOT NULL,
  sort_order INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS pos_floor_blocks (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  floor INTEGER NOT NULL DEFAULT 2,
  label TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'counter',
  x REAL NOT NULL,
  y REAL NOT NULL,
  width REAL NOT NULL,
  height REAL NOT NULL,
  sort_order INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS pos_inventory_items (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  name TEXT NOT NULL,
  sku TEXT,
  unit TEXT NOT NULL DEFAULT 'pcs',
  quantity REAL NOT NULL DEFAULT 0,
  reorder_level REAL NOT NULL DEFAULT 0,
  cost_per_unit REAL,
  menu_item_id TEXT REFERENCES pos_menu(id) ON DELETE SET NULL,
  deduct_per_unit REAL NOT NULL DEFAULT 1,
  notes TEXT DEFAULT '',
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS pos_inventory_movements (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  item_id TEXT NOT NULL REFERENCES pos_inventory_items(id) ON DELETE CASCADE,
  delta REAL NOT NULL,
  quantity_after REAL NOT NULL,
  reason TEXT NOT NULL DEFAULT 'adjustment',
  note TEXT DEFAULT '',
  order_id TEXT REFERENCES pos_orders(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS pos_menu_recipe_lines (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  menu_item_id TEXT NOT NULL REFERENCES pos_menu(id) ON DELETE CASCADE,
  inventory_item_id TEXT NOT NULL REFERENCES pos_inventory_items(id) ON DELETE CASCADE,
  qty_per_unit REAL NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_menu_recipe_menu_inv ON pos_menu_recipe_lines (menu_item_id, inventory_item_id);
`;

function runQuery(db: DatabaseSync, sql: string, params: unknown[] = []): QueryResult {
  const norm = pgSqlToSqlite(sql);
  const trimmed = norm.trim().toUpperCase();
  const stmt = db.prepare(norm);
  const returnsRows = trimmed.startsWith('SELECT') || /\bRETURNING\b/i.test(norm);

  const bind: (string | number | bigint | null | Uint8Array)[] = params.map((p) => {
    if (p === true) return 1;
    if (p === false) return 0;
    if (p === undefined) return null;
    if (p === null) return null;
    if (typeof p === 'string' || typeof p === 'number' || typeof p === 'bigint') return p;
    if (p instanceof Uint8Array) return p;
    return JSON.stringify(p);
  });

  if (returnsRows) {
    const rows = stmt.all(...bind) as Record<string, unknown>[];
    return { rows };
  }

  stmt.run(...bind);
  return { rows: [] };
}

export function createSqliteDb(filePath: string): Db {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const db = new DatabaseSync(filePath);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SQLITE_DDL);

  const self = {
    query(text: string, params?: unknown[]): Promise<QueryResult> {
      return Promise.resolve(runQuery(db, text, params));
    },
    connect(): Promise<DbClient> {
      return Promise.resolve({
        query(t: string, p?: unknown[]) {
          return Promise.resolve(runQuery(db, t, p));
        },
        release() {},
      });
    },
  };
  return self;
}
