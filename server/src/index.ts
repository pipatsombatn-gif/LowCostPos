import express from 'express';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createDb } from './db.js';
import type { Db } from './dbTypes.js';
import {
  migrateFloorColumn,
  migrateFloorBlocks,
  migrateFloorZones,
  migrateMenuImageUrl,
  migrateInventory,
  migrateInventoryDeductPerUnit,
  migrateMenuRecipeLines,
  migrateInventoryMovementsOrderId,
  migrateOrderChannel,
} from './migrate.js';
import { computeOrderInsights } from './reports.js';
import {
  validateStockForOrder,
  deductStockForPaidOrder,
  aggregateOrderLinesByMenuItem,
} from './orderStock.js';
import { seedIfEmpty, seedDefaultFloorZonesIfEmpty, seedSouvenirMenuIfEmpty } from './seed.js';
import { seedExcelMenuImport } from './excelMenuImport.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const menuUploadDir = path.join(__dirname, '..', 'uploads', 'menu');

const PORT = Number(process.env.PORT) || 4000;
const JWT_SECRET = process.env.JWT_SECRET || 'dev-only-change-in-production';

let db!: Db;
let isSqlite = false;

const app = express();
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '2mb' }));

type JwtPayload = { sub: string; username: string };

const USER_ID_PATTERN = /^[a-zA-Z0-9._-]{2,32}$/;

function parseUserId(body: unknown): string {
  const b = body as Record<string, unknown> | null | undefined;
  const raw = b?.userId ?? b?.username;
  return String(raw ?? '').trim();
}

function isValidSixDigitPin(password: string): boolean {
  return /^\d{6}$/.test(password);
}

function isValidUserId(userId: string): boolean {
  return USER_ID_PATTERN.test(userId);
}

function authMiddleware(req: express.Request, res: express.Response, next: express.NextFunction) {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  try {
    const payload = jwt.verify(h.slice(7), JWT_SECRET) as JwtPayload;
    (req as express.Request & { user: JwtPayload }).user = payload;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}

function parseJsonField<T>(v: unknown): T | undefined {
  if (v == null) return undefined;
  if (typeof v === 'string') {
    try {
      return JSON.parse(v) as T;
    } catch {
      return undefined;
    }
  }
  return v as T;
}

function mapTable(row: Record<string, unknown>) {
  const fl = row.floor != null ? Number(row.floor) : 2;
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    capacity: row.capacity,
    currentOrderId: row.current_order_id ?? undefined,
    zone: row.zone ?? undefined,
    layoutX: row.layout_x != null ? Number(row.layout_x) : undefined,
    layoutY: row.layout_y != null ? Number(row.layout_y) : undefined,
    floor: fl === 3 ? 3 : 2,
  };
}

function mapMenu(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    name: row.name,
    price: Number(row.price),
    category: String(row.category ?? ''),
    options: parseJsonField(row.options) ?? row.options,
    imageUrl: row.image_url != null && row.image_url !== '' ? String(row.image_url) : null,
  };
}

function mapMenuRecipeRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    inventoryItemId: String(row.inventory_item_id),
    inventoryName: String(row.name ?? ''),
    unit: String(row.unit ?? 'pcs'),
    qtyPerUnit: Number(row.qty_per_unit),
  };
}

async function saveMenuImageFromDataUrl(dataUrl: string): Promise<string | null> {
  const m = /^data:image\/(jpeg|jpg|png|gif|webp);base64,([\s\S]+)$/i.exec(dataUrl.trim());
  if (!m) return null;
  const rawExt = m[1].toLowerCase();
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
  let buf: Buffer;
  try {
    buf = Buffer.from(m[2].replace(/\s/g, ''), 'base64');
  } catch {
    return null;
  }
  if (buf.length > 2 * 1024 * 1024) return null;
  await fs.mkdir(menuUploadDir, { recursive: true });
  const fname = `${randomUUID()}.${ext}`;
  await fs.writeFile(path.join(menuUploadDir, fname), buf);
  return `/menu-images/${fname}`;
}

function removeStoredMenuImage(storedUrl: string | null | undefined): void {
  if (!storedUrl || !storedUrl.startsWith('/menu-images/')) return;
  const base = path.basename(storedUrl);
  if (!base || base.includes('..')) return;
  fs.unlink(path.join(menuUploadDir, base)).catch(() => {});
}

function mapPromotion(row: Record<string, unknown>) {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    value: Number(row.value),
    active: Boolean(row.active),
    memberOnly: Boolean(row.member_only),
    timeWindows:
      parseJsonField<{ start: string; end: string }[]>(row.time_windows) ??
      (row.time_windows as { start: string; end: string }[] | undefined),
    daysOfWeek:
      parseJsonField<number[]>(row.days_of_week) ?? (row.days_of_week as number[] | undefined),
  };
}

function mapFloorZone(row: Record<string, unknown>) {
  const fl = row.floor != null ? Number(row.floor) : 2;
  return {
    id: String(row.id),
    floor: fl === 3 ? 3 : 2,
    label: String(row.label),
    x: Number(row.x),
    y: Number(row.y),
    width: Number(row.width),
    height: Number(row.height),
    sortOrder: Number(row.sort_order ?? 0),
  };
}

const BLOCK_KINDS = new Set(['counter', 'walkway', 'other']);

const INVENTORY_REASONS = new Set(['adjustment', 'receive', 'sale', 'waste', 'count']);

function mapInventoryItem(row: Record<string, unknown>) {
  const qty = Number(row.quantity);
  const reorder = Number(row.reorder_level ?? 0);
  return {
    id: String(row.id),
    name: String(row.name),
    sku: row.sku != null && String(row.sku) !== '' ? String(row.sku) : null,
    unit: String(row.unit ?? 'pcs'),
    quantity: qty,
    reorderLevel: reorder,
    costPerUnit:
      row.cost_per_unit != null && row.cost_per_unit !== '' ? Number(row.cost_per_unit) : null,
    menuItemId: row.menu_item_id != null && String(row.menu_item_id) !== '' ? String(row.menu_item_id) : null,
    deductPerUnit: (() => {
      const d = Number(row.deduct_per_unit ?? 1);
      return Number.isNaN(d) || d <= 0 ? 1 : d;
    })(),
    notes: String(row.notes ?? ''),
    updatedAt:
      row.updated_at != null
        ? row.updated_at instanceof Date
          ? row.updated_at.toISOString()
          : new Date(String(row.updated_at)).toISOString()
        : null,
    lowStock: qty <= reorder,
  };
}

function mapInventoryMovement(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    itemId: String(row.item_id),
    orderId:
      row.order_id != null && String(row.order_id) !== '' ? String(row.order_id) : null,
    orderTableName:
      row.order_table_name != null && String(row.order_table_name) !== ''
        ? String(row.order_table_name)
        : null,
    orderTotal:
      row.order_total != null && row.order_total !== '' && !Number.isNaN(Number(row.order_total))
        ? Number(row.order_total)
        : null,
    delta: Number(row.delta),
    quantityAfter: Number(row.quantity_after),
    reason: String(row.reason ?? 'adjustment'),
    note: String(row.note ?? ''),
    createdAt:
      row.created_at != null
        ? row.created_at instanceof Date
          ? row.created_at.toISOString()
          : new Date(String(row.created_at)).toISOString()
        : null,
  };
}

async function menuItemIdExists(menuItemId: string): Promise<boolean> {
  const { rows } = await db.query('SELECT id FROM pos_menu WHERE id = $1', [menuItemId]);
  return Boolean(rows[0]);
}

function mapFloorBlock(row: Record<string, unknown>) {
  const fl = row.floor != null ? Number(row.floor) : 2;
  return {
    id: String(row.id),
    floor: fl === 3 ? 3 : 2,
    label: String(row.label ?? ''),
    kind: String(row.kind ?? 'counter'),
    x: Number(row.x),
    y: Number(row.y),
    width: Number(row.width),
    height: Number(row.height),
    sortOrder: Number(row.sort_order ?? 0),
  };
}

function clampZoneRect(
  x: number,
  y: number,
  w: number,
  h: number
): { x: number; y: number; width: number; height: number } {
  const width = Math.min(100, Math.max(5, w));
  const height = Math.min(100, Math.max(5, h));
  const nx = Math.min(100 - width, Math.max(0, x));
  const ny = Math.min(100 - height, Math.max(0, y));
  return {
    x: Math.round(nx * 10) / 10,
    y: Math.round(ny * 10) / 10,
    width: Math.round(width * 10) / 10,
    height: Math.round(height * 10) / 10,
  };
}

async function orderContainsOnlySouvenirMenuItems(
  client: { query: (t: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> },
  rawItems: unknown
): Promise<boolean> {
  const lines = aggregateOrderLinesByMenuItem(rawItems);
  if (lines.length === 0) return false;
  for (const { menuItemId } of lines) {
    const { rows } = await client.query('SELECT category FROM pos_menu WHERE id = $1', [menuItemId]);
    if (!rows[0] || String(rows[0].category) !== 'Souvenir') return false;
  }
  return true;
}

function normOrderChannel(v: unknown): 'dine_in' | 'delivery' {
  const s = String(v ?? '')
    .toLowerCase()
    .trim();
  return s === 'delivery' ? 'delivery' : 'dine_in';
}

function mapOrder(row: Record<string, unknown>) {
  const items = parseJsonField<unknown>(row.items) ?? row.items;
  const promotionApplied =
    parseJsonField<unknown>(row.promotion_applied) ?? row.promotion_applied;
  const ch = String(row.order_channel ?? 'dine_in');
  return {
    id: row.id,
    tableId: row.table_id != null && String(row.table_id) !== '' ? String(row.table_id) : null,
    tableName: row.table_name,
    status: row.status,
    items,
    subtotal: Number(row.subtotal),
    discount: Number(row.discount),
    total: Number(row.total),
    paymentMethod: row.payment_method ?? undefined,
    isMember: Boolean(row.is_member),
    promotionApplied,
    orderChannel: ch === 'delivery' ? 'delivery' : 'dine_in',
    createdAt: row.created_at
      ? (row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at))).toISOString()
      : null,
  };
}

app.get('/health', (_req, res) => {
  res.json({ ok: true, db: isSqlite ? 'sqlite' : 'postgres' });
});

app.post('/auth/register', async (req, res) => {
  try {
    const userId = parseUserId(req.body);
    const password = String(req.body?.password ?? '');
    const displayName = String(req.body?.displayName ?? '').trim();

    if (!userId || !displayName) {
      res.status(400).json({ error: 'กรอก User ID และชื่อที่แสดง' });
      return;
    }
    if (!isValidUserId(userId)) {
      res.status(400).json({
        error: 'User ID ใช้ได้ 2–32 ตัวอักษร: ภาษาอังกฤษ ตัวเลข . _ - เท่านั้น',
      });
      return;
    }
    if (!isValidSixDigitPin(password)) {
      res.status(400).json({ error: 'รหัสผ่านต้องเป็นตัวเลข 6 หลัก' });
      return;
    }
    if (displayName.length > 80) {
      res.status(400).json({ error: 'ชื่อที่แสดงยาวเกิน 80 ตัวอักษร' });
      return;
    }

    const { rows: taken } = await db.query('SELECT id FROM pos_users WHERE username = $1', [userId]);
    if (taken[0]) {
      res.status(409).json({ error: 'User ID นี้ถูกใช้แล้ว' });
      return;
    }

    const hash = await bcrypt.hash(password, 10);
    await db.query(
      'INSERT INTO pos_users (username, password_hash, display_name) VALUES ($1, $2, $3)',
      [userId, hash, displayName]
    );

    const { rows } = await db.query(
      'SELECT id, username, display_name FROM pos_users WHERE username = $1',
      [userId]
    );
    const u = rows[0];
    if (!u) {
      res.status(500).json({ error: 'สร้างบัญชีแล้วแต่อ่านข้อมูลไม่สำเร็จ' });
      return;
    }
    const token = jwt.sign({ sub: String(u.id), username: String(u.username) }, JWT_SECRET, {
      expiresIn: '7d',
    });
    res.status(201).json({
      token,
      user: { id: String(u.id), username: String(u.username), displayName: String(u.display_name) },
    });
  } catch (e) {
    console.error('auth/register', e);
    res.status(500).json({
      error: isSqlite
        ? 'ฐานข้อมูล SQLite มีปัญหา'
        : 'เซิร์ฟเวอร์หรือ Postgres มีปัญหา — ตรวจ DATABASE_URL และว่า DB รันอยู่',
    });
  }
});

app.post('/auth/login', async (req, res) => {
  try {
    const username = parseUserId(req.body);
    const password = String(req.body?.password ?? '');
    if (!username || !password) {
      res.status(400).json({ error: 'กรอก User ID และรหัสผ่าน' });
      return;
    }
    const legacyAdminLogin = username === 'admin' && password === 'admin';
    if (!isValidSixDigitPin(password) && !legacyAdminLogin) {
      res.status(400).json({ error: 'รหัสผ่านต้องเป็นตัวเลข 6 หลัก' });
      return;
    }
    const { rows } = await db.query(
      'SELECT id, username, password_hash, display_name FROM pos_users WHERE username = $1',
      [username]
    );
    const u = rows[0];
    if (!u || !(await bcrypt.compare(password, String(u.password_hash)))) {
      res.status(401).json({ error: 'User ID หรือรหัสผ่านไม่ถูกต้อง' });
      return;
    }
    const token = jwt.sign({ sub: String(u.id), username: String(u.username) }, JWT_SECRET, {
      expiresIn: '7d',
    });
    res.json({
      token,
      user: { id: String(u.id), username: String(u.username), displayName: String(u.display_name) },
    });
  } catch (e) {
    console.error('auth/login', e);
    res.status(500).json({
      error: isSqlite
        ? 'ฐานข้อมูล SQLite มีปัญหา — ลบไฟล์ data/croco-pos.sqlite แล้วรัน API ใหม่'
        : 'เซิร์ฟเวอร์หรือ Postgres มีปัญหา — ตรวจ DATABASE_URL และว่า DB รันอยู่',
    });
  }
});

app.get('/auth/me', authMiddleware, async (req, res) => {
  const u = (req as express.Request & { user: JwtPayload }).user;
  const { rows } = await db.query('SELECT id, username, display_name FROM pos_users WHERE id = $1', [
    u.sub,
  ]);
  const row = rows[0];
  if (!row) {
    res.status(401).json({ error: 'User not found' });
    return;
  }
  res.json({
    user: {
      id: String(row.id),
      username: String(row.username),
      displayName: String(row.display_name),
    },
  });
});

const TABLE_ZONES = new Set(['indoor', 'terrace', 'vip']);
const TABLE_STATUSES = new Set(['available', 'occupied', 'reserved']);

app.get('/tables', authMiddleware, async (_req, res) => {
  const { rows } = await db.query(
    'SELECT id, name, status, capacity, zone, layout_x, layout_y, floor, current_order_id FROM pos_tables ORDER BY floor, name'
  );
  res.json(rows.map(mapTable));
});

app.post('/tables', authMiddleware, async (req, res) => {
  try {
    const b = req.body ?? {};
    const name = String(b.name ?? '').trim();
    const capacity = Number(b.capacity);
    const zone = String(b.zone ?? 'indoor');
    const floor = Number(b.floor ?? 2) === 3 ? 3 : 2;
    if (!name || name.length > 80) {
      res.status(400).json({ error: 'กรอกชื่อโต๊ะ' });
      return;
    }
    if (Number.isNaN(capacity) || capacity < 1 || capacity > 99) {
      res.status(400).json({ error: 'จำนวนที่นั่งต้องอยู่ระหว่าง 1–99' });
      return;
    }
    if (!TABLE_ZONES.has(zone)) {
      res.status(400).json({ error: 'โซนไม่ถูกต้อง (indoor / terrace / vip)' });
      return;
    }
    const id = randomUUID();
    await db.query(
      `INSERT INTO pos_tables (id, name, status, capacity, zone, layout_x, layout_y, floor)
       VALUES ($1,$2,'available',$3,$4,50,50,$5)`,
      [id, name, capacity, zone, floor]
    );
    const { rows } = await db.query(
      'SELECT id, name, status, capacity, zone, layout_x, layout_y, floor, current_order_id FROM pos_tables WHERE id = $1',
      [id]
    );
    const row = rows[0];
    if (!row) {
      res.status(500).json({ error: 'บันทึกโต๊ะแล้วแต่อ่านข้อมูลกลับไม่ได้' });
      return;
    }
    res.status(201).json(mapTable(row));
  } catch (e) {
    console.error('[POST /tables]', e);
    const msg = e instanceof Error ? e.message : String(e);
    res.status(500).json({ error: msg.includes('SQLITE') || msg.includes('duplicate') ? msg : 'สร้างโต๊ะไม่สำเร็จ — ตรวจสอบ API และฐานข้อมูล' });
  }
});

app.patch('/tables/:id', authMiddleware, async (req, res) => {
  const id = req.params.id;
  const { rows: curRows } = await db.query(
    'SELECT id, name, status, capacity, zone, layout_x, layout_y, floor, current_order_id FROM pos_tables WHERE id = $1',
    [id]
  );
  const cur = curRows[0];
  if (!cur) {
    res.status(404).json({ error: 'ไม่พบโต๊ะ' });
    return;
  }
  const b = req.body ?? {};
  const sets: string[] = [];
  const vals: unknown[] = [];
  let n = 1;

  if (b.name !== undefined) {
    const name = String(b.name).trim();
    if (!name || name.length > 80) {
      res.status(400).json({ error: 'ชื่อโต๊ะไม่ถูกต้อง' });
      return;
    }
    sets.push(`name = $${n++}`);
    vals.push(name);
  }
  if (b.capacity !== undefined) {
    const cap = Number(b.capacity);
    if (Number.isNaN(cap) || cap < 1 || cap > 99) {
      res.status(400).json({ error: 'จำนวนที่นั่งต้องอยู่ระหว่าง 1–99' });
      return;
    }
    sets.push(`capacity = $${n++}`);
    vals.push(cap);
  }
  if (b.zone !== undefined) {
    const z = String(b.zone);
    if (!TABLE_ZONES.has(z)) {
      res.status(400).json({ error: 'โซนไม่ถูกต้อง' });
      return;
    }
    sets.push(`zone = $${n++}`);
    vals.push(z);
  }
  if (b.floor !== undefined) {
    const fl = Number(b.floor);
    if (fl !== 2 && fl !== 3) {
      res.status(400).json({ error: 'floor ต้องเป็น 2 หรือ 3' });
      return;
    }
    sets.push(`floor = $${n++}`);
    vals.push(fl);
  }
  if (b.layoutX !== undefined) {
    const layoutX = Number(b.layoutX);
    if (Number.isNaN(layoutX) || layoutX < 0 || layoutX > 100) {
      res.status(400).json({ error: 'layoutX ต้องอยู่ระหว่าง 0–100' });
      return;
    }
    sets.push(`layout_x = $${n++}`);
    vals.push(layoutX);
  }
  if (b.layoutY !== undefined) {
    const layoutY = Number(b.layoutY);
    if (Number.isNaN(layoutY) || layoutY < 0 || layoutY > 100) {
      res.status(400).json({ error: 'layoutY ต้องอยู่ระหว่าง 0–100' });
      return;
    }
    sets.push(`layout_y = $${n++}`);
    vals.push(layoutY);
  }
  if (b.status !== undefined) {
    const st = String(b.status);
    if (!TABLE_STATUSES.has(st)) {
      res.status(400).json({ error: 'สถานะไม่ถูกต้อง' });
      return;
    }
    if (st === 'available' && cur.current_order_id) {
      res.status(400).json({ error: 'มีออเดอร์ค้าง — ปิดบิลก่อนจึงจะตั้งเป็นว่างได้' });
      return;
    }
    sets.push(`status = $${n++}`);
    vals.push(st);
  }

  if (sets.length === 0) {
    res.status(400).json({ error: 'ไม่มีข้อมูลที่จะแก้ไข' });
    return;
  }

  vals.push(id);
  await db.query(`UPDATE pos_tables SET ${sets.join(', ')} WHERE id = $${n}`, vals);
  const { rows } = await db.query(
    'SELECT id, name, status, capacity, zone, layout_x, layout_y, floor, current_order_id FROM pos_tables WHERE id = $1',
    [id]
  );
  res.json(mapTable(rows[0]));
});

app.delete('/tables/:id', authMiddleware, async (req, res) => {
  const id = req.params.id;
  const { rows: curRows } = await db.query(
    'SELECT id, current_order_id, status FROM pos_tables WHERE id = $1',
    [id]
  );
  const cur = curRows[0];
  if (!cur) {
    res.status(404).json({ error: 'ไม่พบโต๊ะ' });
    return;
  }
  if (cur.current_order_id || String(cur.status) === 'occupied') {
    res.status(409).json({ error: 'มีออเดอร์ค้างที่โต๊ะนี้ — ปิดบิลก่อน' });
    return;
  }
  const { rows: ord } = await db.query(
    'SELECT 1 AS x FROM pos_orders WHERE table_id = $1 LIMIT 1',
    [id]
  );
  if (ord[0]) {
    res.status(409).json({ error: 'มีประวัติออเดอร์อ้างโต๊ะนี้ — ลบไม่ได้' });
    return;
  }
  await db.query('DELETE FROM pos_tables WHERE id = $1', [id]);
  res.status(204).end();
});

app.get('/floor-zones', authMiddleware, async (req, res) => {
  const fl = Number(req.query.floor);
  const floor = fl === 3 ? 3 : 2;
  const { rows } = await db.query(
    'SELECT id, floor, label, x, y, width, height, sort_order FROM pos_floor_zones WHERE floor = $1 ORDER BY sort_order, label',
    [floor]
  );
  res.json(rows.map(mapFloorZone));
});

app.post('/floor-zones', authMiddleware, async (req, res) => {
  const b = req.body ?? {};
  const fl = Number(b.floor);
  const floor = fl === 3 ? 3 : 2;
  const label = String(b.label ?? 'โซนใหม่').trim() || 'โซนใหม่';
  const rawX = b.x !== undefined ? Number(b.x) : 10;
  const rawY = b.y !== undefined ? Number(b.y) : 20;
  const rawW = b.width !== undefined ? Number(b.width) : 28;
  const rawH = b.height !== undefined ? Number(b.height) : 22;
  if (label.length > 80) {
    res.status(400).json({ error: 'ชื่อโซนยาวเกิน 80 ตัวอักษร' });
    return;
  }
  if ([rawX, rawY, rawW, rawH].some((n) => Number.isNaN(n))) {
    res.status(400).json({ error: 'ตำแหน่ง/ขนาดไม่ถูกต้อง' });
    return;
  }
  const { x, y, width, height } = clampZoneRect(rawX, rawY, rawW, rawH);
  const sortOrder = b.sortOrder !== undefined ? Number(b.sortOrder) : 0;
  const id = randomUUID();
  await db.query(
    `INSERT INTO pos_floor_zones (id, floor, label, x, y, width, height, sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [id, floor, label, x, y, width, height, Number.isNaN(sortOrder) ? 0 : sortOrder]
  );
  const { rows } = await db.query(
    'SELECT id, floor, label, x, y, width, height, sort_order FROM pos_floor_zones WHERE id = $1',
    [id]
  );
  const row = rows[0];
  if (!row) {
    res.status(500).json({ error: 'สร้างโซนแล้วแต่อ่านข้อมูลไม่สำเร็จ' });
    return;
  }
  res.status(201).json(mapFloorZone(row));
});

app.patch('/floor-zones/:id', authMiddleware, async (req, res) => {
  const id = req.params.id;
  const b = req.body ?? {};
  const { rows: curRows } = await db.query(
    'SELECT id, floor, label, x, y, width, height, sort_order FROM pos_floor_zones WHERE id = $1',
    [id]
  );
  const cur = curRows[0];
  if (!cur) {
    res.status(404).json({ error: 'ไม่พบโซน' });
    return;
  }
  let label = String(cur.label);
  if (b.label !== undefined) {
    const t = String(b.label).trim();
    if (!t || t.length > 80) {
      res.status(400).json({ error: 'ชื่อโซนต้องมี 1–80 ตัวอักษร' });
      return;
    }
    label = t;
  }
  let floor: number = Number(cur.floor) === 3 ? 3 : 2;
  if (b.floor !== undefined) {
    const fl = Number(b.floor);
    floor = fl === 3 ? 3 : 2;
  }
  const cx = Number(cur.x);
  const cy = Number(cur.y);
  const cw = Number(cur.width);
  const ch = Number(cur.height);
  const nx = b.x !== undefined ? Number(b.x) : cx;
  const ny = b.y !== undefined ? Number(b.y) : cy;
  const nw = b.width !== undefined ? Number(b.width) : cw;
  const nh = b.height !== undefined ? Number(b.height) : ch;
  if ([nx, ny, nw, nh].some((n) => Number.isNaN(n))) {
    res.status(400).json({ error: 'ตำแหน่ง/ขนาดไม่ถูกต้อง' });
    return;
  }
  const rect = clampZoneRect(nx, ny, nw, nh);
  let sortOrder = Number(cur.sort_order ?? 0);
  if (b.sortOrder !== undefined) {
    const so = Number(b.sortOrder);
    if (!Number.isNaN(so)) sortOrder = so;
  }
  await db.query(
    `UPDATE pos_floor_zones SET
      floor = $1,
      label = $2,
      x = $3,
      y = $4,
      width = $5,
      height = $6,
      sort_order = $7
    WHERE id = $8`,
    [floor, label, rect.x, rect.y, rect.width, rect.height, sortOrder, id]
  );
  const { rows } = await db.query(
    'SELECT id, floor, label, x, y, width, height, sort_order FROM pos_floor_zones WHERE id = $1',
    [id]
  );
  res.json(mapFloorZone(rows[0]));
});

app.delete('/floor-zones/:id', authMiddleware, async (req, res) => {
  const id = req.params.id;
  const { rows: ex } = await db.query('SELECT id FROM pos_floor_zones WHERE id = $1', [id]);
  if (!ex[0]) {
    res.status(404).json({ error: 'ไม่พบโซน' });
    return;
  }
  await db.query('DELETE FROM pos_floor_zones WHERE id = $1', [id]);
  res.status(204).end();
});

app.get('/floor-blocks', authMiddleware, async (req, res) => {
  const fl = Number(req.query.floor);
  const floor = fl === 3 ? 3 : 2;
  const { rows } = await db.query(
    'SELECT id, floor, label, kind, x, y, width, height, sort_order FROM pos_floor_blocks WHERE floor = $1 ORDER BY sort_order, label',
    [floor]
  );
  res.json(rows.map(mapFloorBlock));
});

app.post('/floor-blocks', authMiddleware, async (req, res) => {
  const b = req.body ?? {};
  const fl = Number(b.floor);
  const floor = fl === 3 ? 3 : 2;
  const kind = String(b.kind ?? 'counter');
  if (!BLOCK_KINDS.has(kind)) {
    res.status(400).json({ error: 'ชนิดไม่ถูกต้อง (counter / walkway / other)' });
    return;
  }
  const defLabel = kind === 'walkway' ? 'ทางเดิน' : kind === 'other' ? 'วัตถุ' : 'เคาน์เตอร์ / บาร์';
  const label = (String(b.label ?? defLabel).trim() || defLabel).slice(0, 80);
  const rawX = b.x !== undefined ? Number(b.x) : 12;
  const rawY = b.y !== undefined ? Number(b.y) : 35;
  const rawW = b.width !== undefined ? Number(b.width) : 22;
  const rawH = b.height !== undefined ? Number(b.height) : 12;
  if ([rawX, rawY, rawW, rawH].some((n) => Number.isNaN(n))) {
    res.status(400).json({ error: 'ตำแหน่ง/ขนาดไม่ถูกต้อง' });
    return;
  }
  const { x, y, width, height } = clampZoneRect(rawX, rawY, rawW, rawH);
  const sortOrder = b.sortOrder !== undefined ? Number(b.sortOrder) : 0;
  const id = randomUUID();
  await db.query(
    `INSERT INTO pos_floor_blocks (id, floor, label, kind, x, y, width, height, sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, floor, label, kind, x, y, width, height, Number.isNaN(sortOrder) ? 0 : sortOrder]
  );
  const { rows } = await db.query(
    'SELECT id, floor, label, kind, x, y, width, height, sort_order FROM pos_floor_blocks WHERE id = $1',
    [id]
  );
  const row = rows[0];
  if (!row) {
    res.status(500).json({ error: 'สร้างวัตถุแล้วแต่อ่านข้อมูลไม่สำเร็จ' });
    return;
  }
  res.status(201).json(mapFloorBlock(row));
});

app.patch('/floor-blocks/:id', authMiddleware, async (req, res) => {
  const id = req.params.id;
  const b = req.body ?? {};
  const { rows: curRows } = await db.query(
    'SELECT id, floor, label, kind, x, y, width, height, sort_order FROM pos_floor_blocks WHERE id = $1',
    [id]
  );
  const cur = curRows[0];
  if (!cur) {
    res.status(404).json({ error: 'ไม่พบวัตถุ' });
    return;
  }
  let label = String(cur.label ?? '');
  if (b.label !== undefined) {
    const t = String(b.label).trim().slice(0, 80);
    if (!t) {
      res.status(400).json({ error: 'ชื่อต้องไม่ว่าง' });
      return;
    }
    label = t;
  }
  let kind = String(cur.kind ?? 'counter');
  if (b.kind !== undefined) {
    const k = String(b.kind);
    if (!BLOCK_KINDS.has(k)) {
      res.status(400).json({ error: 'ชนิดไม่ถูกต้อง' });
      return;
    }
    kind = k;
  }
  let floor: number = Number(cur.floor) === 3 ? 3 : 2;
  if (b.floor !== undefined) {
    const fl = Number(b.floor);
    floor = fl === 3 ? 3 : 2;
  }
  const cx = Number(cur.x);
  const cy = Number(cur.y);
  const cw = Number(cur.width);
  const ch = Number(cur.height);
  const nx = b.x !== undefined ? Number(b.x) : cx;
  const ny = b.y !== undefined ? Number(b.y) : cy;
  const nw = b.width !== undefined ? Number(b.width) : cw;
  const nh = b.height !== undefined ? Number(b.height) : ch;
  if ([nx, ny, nw, nh].some((n) => Number.isNaN(n))) {
    res.status(400).json({ error: 'ตำแหน่ง/ขนาดไม่ถูกต้อง' });
    return;
  }
  const rect = clampZoneRect(nx, ny, nw, nh);
  let sortOrder = Number(cur.sort_order ?? 0);
  if (b.sortOrder !== undefined) {
    const so = Number(b.sortOrder);
    if (!Number.isNaN(so)) sortOrder = so;
  }
  await db.query(
    `UPDATE pos_floor_blocks SET
      floor = $1,
      label = $2,
      kind = $3,
      x = $4,
      y = $5,
      width = $6,
      height = $7,
      sort_order = $8
    WHERE id = $9`,
    [floor, label, kind, rect.x, rect.y, rect.width, rect.height, sortOrder, id]
  );
  const { rows } = await db.query(
    'SELECT id, floor, label, kind, x, y, width, height, sort_order FROM pos_floor_blocks WHERE id = $1',
    [id]
  );
  res.json(mapFloorBlock(rows[0]));
});

app.delete('/floor-blocks/:id', authMiddleware, async (req, res) => {
  const id = req.params.id;
  const { rows: ex } = await db.query('SELECT id FROM pos_floor_blocks WHERE id = $1', [id]);
  if (!ex[0]) {
    res.status(404).json({ error: 'ไม่พบวัตถุ' });
    return;
  }
  await db.query('DELETE FROM pos_floor_blocks WHERE id = $1', [id]);
  res.status(204).end();
});

app.get('/inventory', authMiddleware, async (_req, res) => {
  const { rows } = await db.query(
    `SELECT id, name, sku, unit, quantity, reorder_level, cost_per_unit, menu_item_id, deduct_per_unit, notes, updated_at
     FROM pos_inventory_items ORDER BY name`
  );
  res.json(rows.map(mapInventoryItem));
});

app.post('/inventory', authMiddleware, async (req, res) => {
  const b = req.body ?? {};
  const name = String(b.name ?? '').trim();
  if (!name || name.length > 200) {
    res.status(400).json({ error: 'ชื่อสินค้าต้องมีและไม่เกิน 200 ตัวอักษร' });
    return;
  }
  const unit = (String(b.unit ?? 'pcs').trim().slice(0, 24) || 'pcs').toLowerCase();
  const skuRaw = b.sku != null ? String(b.sku).trim().slice(0, 80) : '';
  const sku = skuRaw || null;
  let quantity = Number(b.quantity ?? 0);
  if (Number.isNaN(quantity)) quantity = 0;
  if (quantity < 0) {
    res.status(400).json({ error: 'จำนวนต้องไม่ติดลบ' });
    return;
  }
  let reorderLevel = Number(b.reorderLevel ?? b.reorder_level ?? 0);
  if (Number.isNaN(reorderLevel) || reorderLevel < 0) reorderLevel = 0;
  let costPerUnit: number | null = null;
  if (b.costPerUnit != null || b.cost_per_unit != null) {
    const c = Number(b.costPerUnit ?? b.cost_per_unit);
    costPerUnit = Number.isNaN(c) || c < 0 ? null : c;
  }
  let menuItemId: string | null = null;
  if (b.menuItemId != null && b.menuItemId !== '') {
    const mid = String(b.menuItemId);
    if (!(await menuItemIdExists(mid))) {
      res.status(400).json({ error: 'ไม่พบรายการเมนูที่เชื่อม' });
      return;
    }
    menuItemId = mid;
  }
  const notes = String(b.notes ?? '').trim().slice(0, 500);
  let deductPerUnit = Number(b.deductPerUnit ?? b.deduct_per_unit ?? 1);
  if (Number.isNaN(deductPerUnit) || deductPerUnit <= 0) deductPerUnit = 1;
  const id = randomUUID();
  await db.query(
    `INSERT INTO pos_inventory_items (id, name, sku, unit, quantity, reorder_level, cost_per_unit, menu_item_id, deduct_per_unit, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [id, name, sku, unit, quantity, reorderLevel, costPerUnit, menuItemId, deductPerUnit, notes]
  );
  if (quantity !== 0) {
    const movId = randomUUID();
    await db.query(
      `INSERT INTO pos_inventory_movements (id, item_id, delta, quantity_after, reason, note)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [movId, id, quantity, quantity, 'count', 'ยอดเริ่มต้น']
    );
  }
  const { rows } = await db.query(
    `SELECT id, name, sku, unit, quantity, reorder_level, cost_per_unit, menu_item_id, deduct_per_unit, notes, updated_at
     FROM pos_inventory_items WHERE id = $1`,
    [id]
  );
  const row = rows[0];
  if (!row) {
    res.status(500).json({ error: 'สร้างรายการแล้วแต่อ่านข้อมูลไม่สำเร็จ' });
    return;
  }
  res.status(201).json(mapInventoryItem(row));
});

app.patch('/inventory/:id', authMiddleware, async (req, res) => {
  const id = req.params.id;
  const { rows: curRows } = await db.query(
    `SELECT id, name, sku, unit, quantity, reorder_level, cost_per_unit, menu_item_id, deduct_per_unit, notes, updated_at
     FROM pos_inventory_items WHERE id = $1`,
    [id]
  );
  const cur = curRows[0];
  if (!cur) {
    res.status(404).json({ error: 'ไม่พบรายการสต็อก' });
    return;
  }
  const b = req.body ?? {};
  const sets: string[] = [];
  const vals: unknown[] = [];
  let n = 1;

  if (b.name !== undefined) {
    const name = String(b.name).trim();
    if (!name || name.length > 200) {
      res.status(400).json({ error: 'ชื่อไม่ถูกต้อง' });
      return;
    }
    sets.push(`name = $${n++}`);
    vals.push(name);
  }
  if (b.unit !== undefined) {
    const unit = (String(b.unit).trim().slice(0, 24) || 'pcs').toLowerCase();
    sets.push(`unit = $${n++}`);
    vals.push(unit);
  }
  if (b.sku !== undefined) {
    const s = String(b.sku).trim().slice(0, 80);
    sets.push(`sku = $${n++}`);
    vals.push(s || null);
  }
  if (b.reorderLevel !== undefined || b.reorder_level !== undefined) {
    const rl = Number(b.reorderLevel ?? b.reorder_level);
    if (Number.isNaN(rl) || rl < 0) {
      res.status(400).json({ error: 'จุดสั่งซื้อไม่ถูกต้อง' });
      return;
    }
    sets.push(`reorder_level = $${n++}`);
    vals.push(rl);
  }
  if (b.costPerUnit !== undefined || b.cost_per_unit !== undefined) {
    const c = Number(b.costPerUnit ?? b.cost_per_unit);
    if (Number.isNaN(c) || c < 0) {
      res.status(400).json({ error: 'ต้นทุนต่อหน่วยไม่ถูกต้อง' });
      return;
    }
    sets.push(`cost_per_unit = $${n++}`);
    vals.push(c);
  }
  if (b.menuItemId !== undefined) {
    const raw = b.menuItemId;
    if (raw === null || raw === '') {
      sets.push(`menu_item_id = $${n++}`);
      vals.push(null);
    } else {
      const mid = String(raw);
      if (!(await menuItemIdExists(mid))) {
        res.status(400).json({ error: 'ไม่พบรายการเมนูที่เชื่อม' });
        return;
      }
      sets.push(`menu_item_id = $${n++}`);
      vals.push(mid);
    }
  }
  if (b.notes !== undefined) {
    sets.push(`notes = $${n++}`);
    vals.push(String(b.notes).trim().slice(0, 500));
  }
  if (b.deductPerUnit !== undefined || b.deduct_per_unit !== undefined) {
    const d = Number(b.deductPerUnit ?? b.deduct_per_unit);
    if (Number.isNaN(d) || d <= 0) {
      res.status(400).json({ error: 'หักต่อหน่วยเมนูต้องมากกว่า 0' });
      return;
    }
    sets.push(`deduct_per_unit = $${n++}`);
    vals.push(d);
  }

  if (sets.length === 0) {
    res.status(400).json({ error: 'ไม่มีข้อมูลที่จะแก้ไข' });
    return;
  }

  sets.push(
    isSqlite ? `updated_at = datetime('now')` : `updated_at = now()`
  );
  vals.push(id);
  await db.query(
    `UPDATE pos_inventory_items SET ${sets.join(', ')} WHERE id = $${n}`,
    vals
  );
  const { rows } = await db.query(
    `SELECT id, name, sku, unit, quantity, reorder_level, cost_per_unit, menu_item_id, deduct_per_unit, notes, updated_at
     FROM pos_inventory_items WHERE id = $1`,
    [id]
  );
  res.json(mapInventoryItem(rows[0]!));
});

app.delete('/inventory/:id', authMiddleware, async (req, res) => {
  const id = req.params.id;
  const { rows: ex } = await db.query('SELECT id FROM pos_inventory_items WHERE id = $1', [id]);
  if (!ex[0]) {
    res.status(404).json({ error: 'ไม่พบรายการสต็อก' });
    return;
  }
  await db.query('DELETE FROM pos_inventory_items WHERE id = $1', [id]);
  res.status(204).end();
});

app.post('/inventory/:id/adjust', authMiddleware, async (req, res) => {
  const id = req.params.id;
  const b = req.body ?? {};
  const delta = Number(b.delta);
  if (Number.isNaN(delta) || delta === 0) {
    res.status(400).json({ error: 'ระบุ delta (จำนวนที่เปลี่ยน) ไม่เป็น 0' });
    return;
  }
  const reason = String(b.reason ?? 'adjustment');
  if (!INVENTORY_REASONS.has(reason)) {
    res.status(400).json({ error: 'เหตุผลไม่ถูกต้อง' });
    return;
  }
  const note = String(b.note ?? '').trim().slice(0, 500);

  const { rows: curRows } = await db.query(
    'SELECT id, quantity FROM pos_inventory_items WHERE id = $1',
    [id]
  );
  const cur = curRows[0];
  if (!cur) {
    res.status(404).json({ error: 'ไม่พบรายการสต็อก' });
    return;
  }
  const prev = Number(cur.quantity);
  const next = prev + delta;
  if (next < 0) {
    res.status(400).json({ error: 'จำนวนหลังปรับติดลบไม่ได้' });
    return;
  }
  const movId = randomUUID();
  await db.query(
    `INSERT INTO pos_inventory_movements (id, item_id, delta, quantity_after, reason, note)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [movId, id, delta, next, reason, note]
  );
  await db.query(
    isSqlite
      ? `UPDATE pos_inventory_items SET quantity = $1, updated_at = datetime('now') WHERE id = $2`
      : `UPDATE pos_inventory_items SET quantity = $1, updated_at = now() WHERE id = $2`,
    [next, id]
  );
  const { rows } = await db.query(
    `SELECT id, name, sku, unit, quantity, reorder_level, cost_per_unit, menu_item_id, deduct_per_unit, notes, updated_at
     FROM pos_inventory_items WHERE id = $1`,
    [id]
  );
  res.json(mapInventoryItem(rows[0]!));
});

app.get('/inventory/:id/movements', authMiddleware, async (req, res) => {
  const id = req.params.id;
  const { rows: ex } = await db.query('SELECT id FROM pos_inventory_items WHERE id = $1', [id]);
  if (!ex[0]) {
    res.status(404).json({ error: 'ไม่พบรายการสต็อก' });
    return;
  }
  const lim = Math.min(100, Math.max(1, Number(req.query.limit) || 40));
  const { rows } = await db.query(
    `SELECT m.id, m.item_id, m.order_id, m.delta, m.quantity_after, m.reason, m.note, m.created_at,
            o.table_name AS order_table_name, o.total AS order_total
     FROM pos_inventory_movements m
     LEFT JOIN pos_orders o ON o.id = m.order_id
     WHERE m.item_id = $1 ORDER BY m.created_at DESC LIMIT ${lim}`,
    [id]
  );
  res.json(rows.map(mapInventoryMovement));
});

app.get('/menu', authMiddleware, async (_req, res) => {
  const { rows } = await db.query(
    'SELECT id, name, price, category, options, image_url FROM pos_menu ORDER BY category, name'
  );
  res.json(rows.map(mapMenu));
});

app.get('/menu/:id/recipe', authMiddleware, async (req, res) => {
  const menuId = req.params.id;
  const { rows: m } = await db.query('SELECT id FROM pos_menu WHERE id = $1', [menuId]);
  if (!m[0]) {
    res.status(404).json({ error: 'ไม่พบเมนู' });
    return;
  }
  const { rows } = await db.query(
    `SELECT r.id, r.inventory_item_id, r.qty_per_unit, i.name, i.unit
     FROM pos_menu_recipe_lines r
     JOIN pos_inventory_items i ON i.id = r.inventory_item_id
     WHERE r.menu_item_id = $1
     ORDER BY i.name`,
    [menuId]
  );
  res.json(rows.map(mapMenuRecipeRow));
});

app.put('/menu/:id/recipe', authMiddleware, async (req, res) => {
  const menuId = req.params.id;
  const { rows: m } = await db.query('SELECT id FROM pos_menu WHERE id = $1', [menuId]);
  if (!m[0]) {
    res.status(404).json({ error: 'ไม่พบเมนู' });
    return;
  }
  const b = req.body ?? {};
  const lines = b.lines;
  if (!Array.isArray(lines)) {
    res.status(400).json({ error: 'ต้องส่ง lines เป็นอาร์เรย์' });
    return;
  }
  const seen = new Set<string>();
  const normalized: { inventoryItemId: string; qtyPerUnit: number }[] = [];
  for (const raw of lines) {
    if (!raw || typeof raw !== 'object') {
      res.status(400).json({ error: 'รายการสูตรไม่ถูกต้อง' });
      return;
    }
    const o = raw as Record<string, unknown>;
    const iid = String(o.inventoryItemId ?? o.inventory_item_id ?? '').trim();
    const q = Number(o.qtyPerUnit ?? o.qty_per_unit);
    if (!iid) {
      res.status(400).json({ error: 'ระบุ inventoryItemId' });
      return;
    }
    if (Number.isNaN(q) || q <= 0) {
      res.status(400).json({ error: 'ปริมาณต่อหน่วยขายต้องมากกว่า 0' });
      return;
    }
    if (seen.has(iid)) {
      res.status(400).json({ error: 'ห้ามซ้ำวัตถุดิบเดียวกันในเมนูเดียว' });
      return;
    }
    seen.add(iid);
    const { rows: inv } = await db.query('SELECT id FROM pos_inventory_items WHERE id = $1', [iid]);
    if (!inv[0]) {
      res.status(400).json({ error: `ไม่พบสต็อก: ${iid}` });
      return;
    }
    normalized.push({ inventoryItemId: iid, qtyPerUnit: q });
  }

  await db.query('DELETE FROM pos_menu_recipe_lines WHERE menu_item_id = $1', [menuId]);
  for (const ln of normalized) {
    const rid = randomUUID();
    await db.query(
      `INSERT INTO pos_menu_recipe_lines (id, menu_item_id, inventory_item_id, qty_per_unit) VALUES ($1,$2,$3,$4)`,
      [rid, menuId, ln.inventoryItemId, ln.qtyPerUnit]
    );
  }

  const { rows: out } = await db.query(
    `SELECT r.id, r.inventory_item_id, r.qty_per_unit, i.name, i.unit
     FROM pos_menu_recipe_lines r
     JOIN pos_inventory_items i ON i.id = r.inventory_item_id
     WHERE r.menu_item_id = $1
     ORDER BY i.name`,
    [menuId]
  );
  res.json(out.map(mapMenuRecipeRow));
});

app.post('/menu', authMiddleware, async (req, res) => {
  const b = req.body ?? {};
  const name = String(b.name ?? '').trim();
  const category = String(b.category ?? '').trim();
  const price = Number(b.price);
  if (!name || !category || Number.isNaN(price) || price < 0) {
    res.status(400).json({ error: 'กรอกชื่อ หมวด และราคาให้ครบ' });
    return;
  }
  let imageUrl: string | null = null;
  const remoteUrl =
    typeof b.imageUrl === 'string' ? b.imageUrl.trim() : '';
  if (remoteUrl && /^https:\/\//i.test(remoteUrl) && remoteUrl.length < 2000) {
    imageUrl = remoteUrl;
  } else if (typeof b.imageDataUrl === 'string' && b.imageDataUrl.length > 0) {
    imageUrl = await saveMenuImageFromDataUrl(b.imageDataUrl);
    if (!imageUrl) {
      res.status(400).json({ error: 'รูปไม่ถูกต้องหรือใหญ่เกิน 2MB' });
      return;
    }
  }
  let optStr: string | null = null;
  if (b.options !== undefined && b.options !== null) {
    optStr = JSON.stringify(b.options);
  }
  const id = randomUUID();
  const { rows } = await db.query(
    isSqlite
      ? `INSERT INTO pos_menu (id, name, price, category, options, image_url) VALUES ($1,$2,$3,$4,$5,$6)
         RETURNING id, name, price, category, options, image_url`
      : `INSERT INTO pos_menu (id, name, price, category, options, image_url) VALUES ($1,$2,$3,$4,$5::jsonb,$6)
         RETURNING id, name, price, category, options, image_url`,
    [id, name, price, category, optStr, imageUrl]
  );
  res.status(201).json(mapMenu(rows[0]));
});

app.patch('/menu/:id', authMiddleware, async (req, res) => {
  const id = req.params.id;
  const { rows: curRows } = await db.query(
    'SELECT id, name, price, category, options, image_url FROM pos_menu WHERE id = $1',
    [id]
  );
  const cur = curRows[0];
  if (!cur) {
    res.status(404).json({ error: 'ไม่พบเมนู' });
    return;
  }
  const b = req.body ?? {};
  const sets: string[] = [];
  const vals: unknown[] = [];
  let n = 1;

  if (b.name !== undefined) {
    const name = String(b.name).trim();
    if (!name) {
      res.status(400).json({ error: 'ชื่อต้องไม่ว่าง' });
      return;
    }
    sets.push(`name = $${n++}`);
    vals.push(name);
  }
  if (b.category !== undefined) {
    const category = String(b.category).trim();
    if (!category) {
      res.status(400).json({ error: 'หมวดต้องไม่ว่าง' });
      return;
    }
    sets.push(`category = $${n++}`);
    vals.push(category);
  }
  if (b.price !== undefined) {
    const price = Number(b.price);
    if (Number.isNaN(price) || price < 0) {
      res.status(400).json({ error: 'ราคาไม่ถูกต้อง' });
      return;
    }
    sets.push(`price = $${n++}`);
    vals.push(price);
  }
  if (b.options !== undefined) {
    sets.push(`options = $${n++}${isSqlite ? '' : '::jsonb'}`);
    vals.push(b.options === null ? null : JSON.stringify(b.options));
  }

  if (b.clearImage === true) {
    removeStoredMenuImage(cur.image_url != null ? String(cur.image_url) : null);
    sets.push(`image_url = $${n++}`);
    vals.push(null);
  } else if (typeof b.imageUrl === 'string') {
    const u = b.imageUrl.trim();
    if (u && /^https:\/\//i.test(u) && u.length < 2000) {
      removeStoredMenuImage(cur.image_url != null ? String(cur.image_url) : null);
      sets.push(`image_url = $${n++}`);
      vals.push(u);
    }
  } else if (typeof b.imageDataUrl === 'string' && b.imageDataUrl.length > 0) {
    const saved = await saveMenuImageFromDataUrl(b.imageDataUrl);
    if (!saved) {
      res.status(400).json({ error: 'รูปไม่ถูกต้องหรือใหญ่เกิน 2MB' });
      return;
    }
    removeStoredMenuImage(cur.image_url != null ? String(cur.image_url) : null);
    sets.push(`image_url = $${n++}`);
    vals.push(saved);
  }

  if (sets.length === 0) {
    res.status(400).json({ error: 'ไม่มีข้อมูลที่จะแก้ไข' });
    return;
  }

  vals.push(id);
  await db.query(`UPDATE pos_menu SET ${sets.join(', ')} WHERE id = $${n}`, vals);
  const { rows } = await db.query(
    'SELECT id, name, price, category, options, image_url FROM pos_menu WHERE id = $1',
    [id]
  );
  res.json(mapMenu(rows[0]));
});

app.get('/promotions', authMiddleware, async (_req, res) => {
  const { rows } = await db.query(
    'SELECT id, name, type, value, active, member_only, time_windows, days_of_week FROM pos_promotions ORDER BY name'
  );
  res.json(rows.map(mapPromotion));
});

app.get('/reports/insights', authMiddleware, async (req, res) => {
  try {
    const now = Date.now();
    const defaultFrom = now - 7 * 24 * 60 * 60 * 1000;
    const fromMs = Date.parse(String(req.query.from ?? '')) || defaultFrom;
    const toRaw = String(req.query.to ?? '');
    const toMs = toRaw ? Date.parse(toRaw) : now;
    if (Number.isNaN(fromMs) || Number.isNaN(toMs) || toMs <= fromMs) {
      res.status(400).json({ error: 'ช่วงเวลาไม่ถูกต้อง — ใช้ from/to เป็น ISO date' });
      return;
    }
    const fromIso = new Date(fromMs).toISOString();
    const toIsoInclusive = new Date(toMs).toISOString();
    const payload = await computeOrderInsights(db, fromIso, toIsoInclusive);
    res.json(payload);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'สร้างรายงานไม่สำเร็จ' });
  }
});

app.get('/orders', authMiddleware, async (req, res) => {
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? '40'), 10) || 40));
  const { rows } = await db.query(
    `SELECT id, table_id, table_name, status, items, subtotal, discount, total, payment_method,
            is_member, promotion_applied, cash_received, created_at, order_channel
     FROM pos_orders ORDER BY created_at DESC LIMIT $1`,
    [limit]
  );
  res.json(rows.map(mapOrder));
});

app.get('/orders/:id', authMiddleware, async (req, res) => {
  const id = req.params.id;
  const { rows } = await db.query(
    `SELECT id, table_id, table_name, status, items, subtotal, discount, total, payment_method,
            is_member, promotion_applied, cash_received, created_at, order_channel
     FROM pos_orders WHERE id = $1`,
    [id]
  );
  const row = rows[0];
  if (!row) {
    res.status(404).json({ error: 'ไม่พบออเดอร์' });
    return;
  }
  res.json(mapOrder(row));
});

app.patch('/orders/:id', authMiddleware, async (req, res) => {
  const id = req.params.id;
  const { rows: curRows } = await db.query(
    `SELECT id, table_id, table_name, status, items, subtotal, discount, total, payment_method,
            is_member, promotion_applied, cash_received, created_at, order_channel
     FROM pos_orders WHERE id = $1`,
    [id]
  );
  const cur = curRows[0];
  if (!cur) {
    res.status(404).json({ error: 'ไม่พบออเดอร์' });
    return;
  }
  const curStatus = String(cur.status ?? '');
  if (curStatus !== 'pending') {
    res.status(400).json({ error: 'แก้ได้เฉพาะบิลที่ยังไม่ชำระ (pending)' });
    return;
  }

  const b = req.body ?? {};

  if (b.status === 'paid') {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const { rows: trows } = await client.query(
        'SELECT id, current_order_id FROM pos_tables WHERE id = $1',
        [cur.table_id]
      );
      const tbl = trows[0];
      if (!tbl || String(tbl.current_order_id ?? '') !== String(id)) {
        await client.query('ROLLBACK');
        res.status(409).json({ error: 'โต๊ะไม่ตรงกับบิลเปิดนี้ — รีเฟรชแล้วลองใหม่' });
        return;
      }

      const itemsPayload = b.items !== undefined ? b.items : parseJsonField<unknown>(cur.items) ?? cur.items;
      const stockErr = await validateStockForOrder(client, itemsPayload);
      if (stockErr) {
        await client.query('ROLLBACK');
        res.status(400).json({ error: stockErr });
        return;
      }

      const itemsStr = JSON.stringify(itemsPayload ?? []);
      let promoStr: string | null;
      if (b.promotionApplied !== undefined) {
        promoStr = b.promotionApplied == null ? null : JSON.stringify(b.promotionApplied);
      } else {
        const p = cur.promotion_applied;
        if (p == null || p === '') promoStr = null;
        else if (typeof p === 'string') promoStr = p;
        else promoStr = JSON.stringify(p);
      }
      const subtotal = Number(b.subtotal ?? cur.subtotal);
      const discount = Number(b.discount ?? cur.discount);
      const total = Number(b.total ?? cur.total);
      const paymentMethod = b.paymentMethod ?? null;
      const cashReceived = b.cashReceived ?? null;
      const memberVal = isSqlite
        ? b.isMember !== undefined
          ? b.isMember
            ? 1
            : 0
          : Number(cur.is_member ?? 0)
            ? 1
            : 0
        : b.isMember !== undefined
          ? Boolean(b.isMember)
          : Boolean(cur.is_member);

      const curCh = normOrderChannel(cur.order_channel);
      const orderChannel =
        b.orderChannel !== undefined || b.order_channel !== undefined
          ? normOrderChannel(b.orderChannel ?? b.order_channel)
          : curCh;

      await client.query(
        isSqlite
          ? `UPDATE pos_orders SET
              status = $1,
              items = $2,
              subtotal = $3,
              discount = $4,
              total = $5,
              payment_method = $6,
              is_member = $7,
              promotion_applied = $8,
              cash_received = $9,
              order_channel = $10
            WHERE id = $11`
          : `UPDATE pos_orders SET
              status = $1,
              items = $2::jsonb,
              subtotal = $3,
              discount = $4,
              total = $5,
              payment_method = $6,
              is_member = $7,
              promotion_applied = $8::jsonb,
              cash_received = $9,
              order_channel = $10
            WHERE id = $11`,
        [
          'paid',
          itemsStr,
          subtotal,
          discount,
          total,
          paymentMethod,
          memberVal,
          promoStr,
          cashReceived,
          orderChannel,
          id,
        ]
      );

      await deductStockForPaidOrder(client, id, itemsPayload, isSqlite);
      await client.query(`UPDATE pos_tables SET status = $1, current_order_id = NULL WHERE id = $2`, [
        'available',
        cur.table_id,
      ]);
      await client.query('COMMIT');

      const { rows: out } = await db.query(
        `SELECT id, table_id, table_name, status, items, subtotal, discount, total, payment_method,
                is_member, promotion_applied, cash_received, created_at, order_channel
         FROM pos_orders WHERE id = $1`,
        [id]
      );
      res.json(mapOrder(out[0]!));
    } catch (e) {
      await client.query('ROLLBACK');
      console.error(e);
      res.status(500).json({ error: 'ชำระเงินไม่สำเร็จ' });
    } finally {
      client.release();
    }
    return;
  }

  const append = b.appendItems;
  if (append != null) {
    if (!Array.isArray(append) || append.length === 0) {
      res.status(400).json({ error: 'appendItems ต้องเป็นอาร์เรย์ที่ไม่ว่าง' });
      return;
    }
    const existing = parseJsonField<unknown[]>(cur.items) ?? [];
    const base = Array.isArray(existing) ? existing : [];
    const merged = [...base, ...append];
    const itemsStr = JSON.stringify(merged);
    const subtotal = Number(b.subtotal);
    const discount = Number(b.discount);
    const total = Number(b.total);
    if (Number.isNaN(subtotal) || Number.isNaN(discount) || Number.isNaN(total)) {
      res.status(400).json({ error: 'กรอก subtotal, discount, total หลังรวมรายการ' });
      return;
    }
    const sets: string[] = [
      isSqlite ? 'items = $1' : 'items = $1::jsonb',
      'subtotal = $2',
      'discount = $3',
      'total = $4',
    ];
    const vals: unknown[] = [itemsStr, subtotal, discount, total];
    let pn = 5;
    if (b.promotionApplied !== undefined) {
      sets.push(
        isSqlite ? `promotion_applied = $${pn}` : `promotion_applied = $${pn}::jsonb`
      );
      vals.push(b.promotionApplied == null ? null : JSON.stringify(b.promotionApplied));
      pn += 1;
    }
    if (b.isMember !== undefined) {
      sets.push(`is_member = $${pn}`);
      vals.push(isSqlite ? (b.isMember ? 1 : 0) : b.isMember);
      pn += 1;
    }
    vals.push(id);
    await db.query(`UPDATE pos_orders SET ${sets.join(', ')} WHERE id = $${pn}`, vals);

    const { rows: out } = await db.query(
      `SELECT id, table_id, table_name, status, items, subtotal, discount, total, payment_method,
              is_member, promotion_applied, cash_received, created_at, order_channel
       FROM pos_orders WHERE id = $1`,
      [id]
    );
    res.json(mapOrder(out[0]!));
    return;
  }

  res.status(400).json({ error: 'ระบุ status: paid หรือ appendItems' });
});

app.post('/orders', authMiddleware, async (req, res) => {
  const b = req.body ?? {};
  const tableIdRaw = b.tableId;
  const tableId =
    tableIdRaw != null && String(tableIdRaw).trim() !== '' ? String(tableIdRaw) : null;

  const itemsStr = JSON.stringify(b.items ?? []);
  const promoStr = b.promotionApplied ? JSON.stringify(b.promotionApplied) : null;
  const orderStatus = String(b.status ?? 'paid');

  if (orderStatus !== 'paid' && orderStatus !== 'pending') {
    res.status(400).json({ error: 'รองรับเฉพาะ status เป็น paid หรือ pending' });
    return;
  }

  if (orderStatus === 'pending' && !tableId) {
    res.status(400).json({ error: 'ส่งครัวต้องเลือกโต๊ะ' });
    return;
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    let souvenirCounter = false;
    if (!tableId) {
      souvenirCounter = await orderContainsOnlySouvenirMenuItems(client, b.items);
      if (!souvenirCounter) {
        await client.query('ROLLBACK');
        res.status(400).json({ error: 'ต้องเลือกโต๊ะ — ยกเว้นเมนู Souvenir อย่างเดียว' });
        return;
      }
      if (orderStatus !== 'paid') {
        await client.query('ROLLBACK');
        res.status(400).json({ error: 'บิลเคาน์เตอร์ของที่ระลึกชำระทันทีได้เท่านั้น' });
        return;
      }
    }

    if (!souvenirCounter) {
      const { rows: tabChk } = await client.query(
        'SELECT current_order_id FROM pos_tables WHERE id = $1',
        [tableId]
      );
      if (!tabChk[0]) {
        await client.query('ROLLBACK');
        res.status(404).json({ error: 'ไม่พบโต๊ะ' });
        return;
      }

      if (orderStatus === 'pending') {
        if (tabChk[0].current_order_id) {
          await client.query('ROLLBACK');
          res.status(409).json({
            error: 'โต๊ะนี้มีบิลเปิดอยู่แล้ว — ใช้ปุ่มส่งครัวเพื่อสั่งเพิ่ม',
          });
          return;
        }
        const rawItems = b.items ?? [];
        if (!Array.isArray(rawItems) || rawItems.length === 0) {
          await client.query('ROLLBACK');
          res.status(400).json({ error: 'ส่งครัวต้องมีรายการอาหาร' });
          return;
        }
      }

      if (orderStatus === 'paid') {
        if (tabChk[0].current_order_id) {
          await client.query('ROLLBACK');
          res.status(409).json({
            error: 'โต๊ะมีบิลค้าง — ชำระจากบิลเปิด (หรือรวมในบิลเดียวกัน) ไม่ใช้บิลใหม่',
          });
          return;
        }
        const stockErr = await validateStockForOrder(client, b.items);
        if (stockErr) {
          await client.query('ROLLBACK');
          res.status(400).json({ error: stockErr });
          return;
        }
      }
    } else {
      const stockErr = await validateStockForOrder(client, b.items);
      if (stockErr) {
        await client.query('ROLLBACK');
        res.status(400).json({ error: stockErr });
        return;
      }
    }

    const newOrderChannel = normOrderChannel(b.orderChannel ?? b.order_channel);
    const defaultTableName = souvenirCounter ? 'ของที่ระลึก · เคาน์เตอร์' : null;

    const orderRes = await client.query(
      `INSERT INTO pos_orders (
        table_id, table_name, status, items, subtotal, discount, total,
        payment_method, is_member, promotion_applied, cash_received, order_channel
      ) VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10::jsonb,$11,$12)
      RETURNING id, table_id, table_name, status, items, subtotal, discount, total, payment_method,
                is_member, promotion_applied, created_at, order_channel`,
      [
        tableId,
        b.tableName != null && String(b.tableName).trim() !== '' ? String(b.tableName) : defaultTableName,
        orderStatus,
        itemsStr,
        b.subtotal ?? 0,
        b.discount ?? 0,
        b.total ?? 0,
        b.paymentMethod ?? null,
        isSqlite ? (b.isMember ? 1 : 0) : (b.isMember ?? false),
        promoStr,
        b.cashReceived ?? null,
        newOrderChannel,
      ]
    );
    const orderRow = orderRes.rows[0];
    if (!orderRow) {
      await client.query('ROLLBACK');
      res.status(500).json({ error: 'Failed to create order' });
      return;
    }
    if (orderStatus === 'paid') {
      await deductStockForPaidOrder(client, String(orderRow.id), b.items, isSqlite);
      if (tableId) {
        await client.query(`UPDATE pos_tables SET status = $1, current_order_id = NULL WHERE id = $2`, [
          'available',
          tableId,
        ]);
      }
    } else if (orderStatus === 'pending' && tableId) {
      await client.query(`UPDATE pos_tables SET status = $1, current_order_id = $2 WHERE id = $3`, [
        'occupied',
        String(orderRow.id),
        tableId,
      ]);
    }
    await client.query('COMMIT');
    res.status(201).json(mapOrder(orderRow));
  } catch (e) {
    await client.query('ROLLBACK');
    console.error(e);
    res.status(500).json({ error: 'Failed to create order' });
  } finally {
    client.release();
  }
});

async function waitForPostgres(adb: Db, maxAttempts = 40) {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      await adb.query('SELECT 1');
      return;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(`[db] รอ Postgres… (${i + 1}/${maxAttempts}) ${msg}`);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw new Error('เชื่อม Postgres ไม่ได้หลังรอหลายครั้ง — ตรวจ docker compose และ DATABASE_URL');
}

async function main() {
  const bundle = await createDb();
  db = bundle.db;
  isSqlite = bundle.isSqlite;
  if (!isSqlite) {
    await waitForPostgres(db);
  }
  await migrateFloorColumn(db, isSqlite);
  await migrateFloorZones(db, isSqlite);
  await migrateFloorBlocks(db, isSqlite);
  await migrateMenuImageUrl(db, isSqlite);
  await migrateInventory(db, isSqlite);
  await migrateInventoryDeductPerUnit(db, isSqlite);
  await migrateMenuRecipeLines(db, isSqlite);
  await migrateInventoryMovementsOrderId(db, isSqlite);
  await migrateOrderChannel(db, isSqlite);
  await fs.mkdir(menuUploadDir, { recursive: true });
  app.use(
    '/menu-images',
    express.static(menuUploadDir, {
      maxAge: 0,
      setHeaders(res) {
        res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');
      },
    })
  );
  await seedIfEmpty(db, isSqlite);
  await seedSouvenirMenuIfEmpty(db, isSqlite);
  await seedExcelMenuImport(db, isSqlite);
  await seedDefaultFloorZonesIfEmpty(db, isSqlite);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `POS API listening on :${PORT} (${isSqlite ? 'SQLite data/croco-pos.sqlite' : 'Postgres'})`
    );
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
