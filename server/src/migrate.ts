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
/** สี่เหลี่ยมทึบบนผัง (เคาน์เตอร์ / ทางเดิน ฯลฯ) */
export async function migrateFloorBlocks(db: Db, isSqlite: boolean): Promise<void> {
  if (isSqlite) {
    await db.query(`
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
      )
    `);
  } else {
    await db.query(`
      CREATE TABLE IF NOT EXISTS pos_floor_blocks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        floor INT NOT NULL DEFAULT 2,
        label TEXT NOT NULL DEFAULT '',
        kind VARCHAR(24) NOT NULL DEFAULT 'counter',
        x DOUBLE PRECISION NOT NULL,
        y DOUBLE PRECISION NOT NULL,
        width DOUBLE PRECISION NOT NULL,
        height DOUBLE PRECISION NOT NULL,
        sort_order INT DEFAULT 0
      )
    `);
  }
}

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

/** สต็อกสินค้า + ประวัติการเคลื่อนไหว */
export async function migrateInventory(db: Db, isSqlite: boolean): Promise<void> {
  if (isSqlite) {
    await db.query(`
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
      )
    `);
    await db.query(`
      CREATE TABLE IF NOT EXISTS pos_inventory_movements (
        id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        item_id TEXT NOT NULL REFERENCES pos_inventory_items(id) ON DELETE CASCADE,
        delta REAL NOT NULL,
        quantity_after REAL NOT NULL,
        reason TEXT NOT NULL DEFAULT 'adjustment',
        note TEXT DEFAULT '',
        order_id TEXT REFERENCES pos_orders(id) ON DELETE SET NULL,
        created_at TEXT DEFAULT (datetime('now'))
      )
    `);
    await db.query(
      `CREATE INDEX IF NOT EXISTS idx_pos_inv_move_item ON pos_inventory_movements (item_id, created_at DESC)`
    );
  } else {
    await db.query(`
      CREATE TABLE IF NOT EXISTS pos_inventory_items (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        sku TEXT,
        unit TEXT NOT NULL DEFAULT 'pcs',
        quantity NUMERIC(14, 4) NOT NULL DEFAULT 0,
        reorder_level NUMERIC(14, 4) NOT NULL DEFAULT 0,
        cost_per_unit NUMERIC(14, 4),
        menu_item_id UUID REFERENCES pos_menu(id) ON DELETE SET NULL,
        deduct_per_unit NUMERIC(14, 4) NOT NULL DEFAULT 1,
        notes TEXT DEFAULT '',
        updated_at TIMESTAMPTZ DEFAULT now()
      )
    `);
    await db.query(`
      CREATE TABLE IF NOT EXISTS pos_inventory_movements (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        item_id UUID NOT NULL REFERENCES pos_inventory_items(id) ON DELETE CASCADE,
        delta NUMERIC(14, 4) NOT NULL,
        quantity_after NUMERIC(14, 4) NOT NULL,
        reason TEXT NOT NULL DEFAULT 'adjustment',
        note TEXT DEFAULT '',
        order_id UUID REFERENCES pos_orders(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ DEFAULT now()
      )
    `);
    await db.query(`
      CREATE INDEX IF NOT EXISTS idx_pos_inv_move_item ON pos_inventory_movements (item_id, created_at DESC)
    `);
  }
}

/** หักสต็อกต่อหน่วยเมนู (DB เดิมยังไม่มีคอลัมน์) */
export async function migrateInventoryDeductPerUnit(db: Db, isSqlite: boolean): Promise<void> {
  try {
    if (isSqlite) {
      await db.query('ALTER TABLE pos_inventory_items ADD COLUMN deduct_per_unit REAL NOT NULL DEFAULT 1');
    } else {
      await db.query(
        'ALTER TABLE pos_inventory_items ADD COLUMN IF NOT EXISTS deduct_per_unit NUMERIC(14, 4) NOT NULL DEFAULT 1'
      );
    }
  } catch {
    /* SQLite: คอลัมน์มีแล้ว */
  }
}

/** สูตรเมนู ↔ วัตถุดิบ (หลายรายการต่อเมนู) */
export async function migrateMenuRecipeLines(db: Db, isSqlite: boolean): Promise<void> {
  if (isSqlite) {
    await db.query(`
      CREATE TABLE IF NOT EXISTS pos_menu_recipe_lines (
        id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        menu_item_id TEXT NOT NULL REFERENCES pos_menu(id) ON DELETE CASCADE,
        inventory_item_id TEXT NOT NULL REFERENCES pos_inventory_items(id) ON DELETE CASCADE,
        qty_per_unit REAL NOT NULL
      )
    `);
    await db.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_menu_recipe_menu_inv ON pos_menu_recipe_lines (menu_item_id, inventory_item_id)`
    );
  } else {
    await db.query(`
      CREATE TABLE IF NOT EXISTS pos_menu_recipe_lines (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        menu_item_id UUID NOT NULL REFERENCES pos_menu(id) ON DELETE CASCADE,
        inventory_item_id UUID NOT NULL REFERENCES pos_inventory_items(id) ON DELETE CASCADE,
        qty_per_unit NUMERIC(14, 4) NOT NULL,
        UNIQUE (menu_item_id, inventory_item_id)
      )
    `);
    await db.query(
      `CREATE INDEX IF NOT EXISTS idx_menu_recipe_menu ON pos_menu_recipe_lines (menu_item_id)`
    );
  }
}

/** DB เก่า: ตาราง movements อาจไม่มี order_id — หักสต็อกแล้วไม่ผู้ออเดอร์ */
export async function migrateInventoryMovementsOrderId(db: Db, isSqlite: boolean): Promise<void> {
  try {
    if (isSqlite) {
      await db.query(
        `ALTER TABLE pos_inventory_movements ADD COLUMN order_id TEXT REFERENCES pos_orders(id) ON DELETE SET NULL`
      );
    } else {
      await db.query(`
        ALTER TABLE pos_inventory_movements
        ADD COLUMN IF NOT EXISTS order_id UUID REFERENCES pos_orders(id) ON DELETE SET NULL
      `);
    }
  } catch {
    /* คอลัมน์มีแล้ว */
  }
}

/** ช่องทางขาย: หน้าร้าน vs เดลิเวอรี */
export async function migrateOrderChannel(db: Db, isSqlite: boolean): Promise<void> {
  try {
    if (isSqlite) {
      await db.query(
        `ALTER TABLE pos_orders ADD COLUMN order_channel TEXT NOT NULL DEFAULT 'dine_in'`
      );
    } else {
      await db.query(`
        ALTER TABLE pos_orders
        ADD COLUMN IF NOT EXISTS order_channel VARCHAR(24) NOT NULL DEFAULT 'dine_in'
      `);
    }
  } catch {
    /* คอลัมน์มีแล้ว */
  }
}
