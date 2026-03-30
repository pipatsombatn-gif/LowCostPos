import type { Db } from './dbTypes.js';

/** เพิ่มคอลัมน์ floor ถ้ายังไม่มี (DB เดิม / SQLite ที่สร้างก่อนมีฟีเจอร์ชั้น) */
export async function migrateFloorColumn(db: Db, isSqlite: boolean): Promise<void> {
  try {
    if (isSqlite) {
      await db.query('ALTER TABLE pos_tables ADD COLUMN floor INTEGER DEFAULT 2');
    } else {
      await db.query('ALTER TABLE pos_tables ADD COLUMN IF NOT EXISTS floor INTEGER DEFAULT 2');
    }
  } catch {
    /* SQLite: คอลัมน์มีแล้ว */
  }
  try {
    await db.query('UPDATE pos_tables SET floor = 2 WHERE floor IS NULL');
  } catch {
    /* ignore */
  }
}

/** ตารางกรอบโซนบนผัง (ต่อชั้น) — DB เดิมยังไม่มี */
export async function migrateFloorZones(db: Db, isSqlite: boolean): Promise<void> {
  if (isSqlite) {
    await db.query(`
      CREATE TABLE IF NOT EXISTS pos_floor_zones (
        id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        floor INTEGER NOT NULL DEFAULT 2,
        label TEXT NOT NULL,
        x REAL NOT NULL,
        y REAL NOT NULL,
        width REAL NOT NULL,
        height REAL NOT NULL,
        sort_order INTEGER DEFAULT 0
      )
    `);
  } else {
    await db.query(`
      CREATE TABLE IF NOT EXISTS pos_floor_zones (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        floor INT NOT NULL DEFAULT 2,
        label TEXT NOT NULL,
        x DOUBLE PRECISION NOT NULL,
        y DOUBLE PRECISION NOT NULL,
        width DOUBLE PRECISION NOT NULL,
        height DOUBLE PRECISION NOT NULL,
        sort_order INT DEFAULT 0
      )
    `);
  }
}

/** รูปเมนู (URL ภายใน เช่น /menu-images/...) — DB เดิมยังไม่มี */
export async function migrateMenuImageUrl(db: Db, isSqlite: boolean): Promise<void> {
  try {
    if (isSqlite) {
      await db.query('ALTER TABLE pos_menu ADD COLUMN image_url TEXT');
    } else {
      await db.query('ALTER TABLE pos_menu ADD COLUMN IF NOT EXISTS image_url TEXT');
    }
  } catch {
    /* SQLite: คอลัมน์มีแล้ว */
  }
}
