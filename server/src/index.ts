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
import { migrateFloorColumn, migrateFloorZones, migrateMenuImageUrl } from './migrate.js';
import { seedIfEmpty, seedDefaultFloorZonesIfEmpty } from './seed.js';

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
    category: row.category,
    options: parseJsonField(row.options) ?? row.options,
    imageUrl: row.image_url != null && row.image_url !== '' ? String(row.image_url) : null,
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

function mapOrder(row: Record<string, unknown>) {
  const items = parseJsonField<unknown>(row.items) ?? row.items;
  const promotionApplied =
    parseJsonField<unknown>(row.promotion_applied) ?? row.promotion_applied;
  return {
    id: row.id,
    tableId: row.table_id,
    tableName: row.table_name,
    status: row.status,
    items,
    subtotal: Number(row.subtotal),
    discount: Number(row.discount),
    total: Number(row.total),
    paymentMethod: row.payment_method ?? undefined,
    isMember: Boolean(row.is_member),
    promotionApplied,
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

app.get('/tables', authMiddleware, async (_req, res) => {
  const { rows } = await db.query(
    'SELECT id, name, status, capacity, zone, layout_x, layout_y, floor, current_order_id FROM pos_tables ORDER BY floor, name'
  );
  res.json(rows.map(mapTable));
});

app.patch('/tables/:id', authMiddleware, async (req, res) => {
  const id = req.params.id;
  const b = req.body ?? {};
  const layoutX = b.layoutX !== undefined ? Number(b.layoutX) : null;
  const layoutY = b.layoutY !== undefined ? Number(b.layoutY) : null;
  const floor = b.floor !== undefined ? Number(b.floor) : null;

  if (layoutX !== null && (Number.isNaN(layoutX) || layoutX < 0 || layoutX > 100)) {
    res.status(400).json({ error: 'layoutX ต้องอยู่ระหว่าง 0–100' });
    return;
  }
  if (layoutY !== null && (Number.isNaN(layoutY) || layoutY < 0 || layoutY > 100)) {
    res.status(400).json({ error: 'layoutY ต้องอยู่ระหว่าง 0–100' });
    return;
  }
  if (floor !== null && floor !== 2 && floor !== 3) {
    res.status(400).json({ error: 'floor ต้องเป็น 2 หรือ 3' });
    return;
  }

  await db.query(
    `UPDATE pos_tables SET
      layout_x = COALESCE($1, layout_x),
      layout_y = COALESCE($2, layout_y),
      floor = COALESCE($3, floor)
    WHERE id = $4`,
    [layoutX, layoutY, floor, id]
  );
  const { rows } = await db.query(
    'SELECT id, name, status, capacity, zone, layout_x, layout_y, floor, current_order_id FROM pos_tables WHERE id = $1',
    [id]
  );
  const row = rows[0];
  if (!row) {
    res.status(404).json({ error: 'ไม่พบโต๊ะ' });
    return;
  }
  res.json(mapTable(row));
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

app.get('/menu', authMiddleware, async (_req, res) => {
  const { rows } = await db.query(
    'SELECT id, name, price, category, options, image_url FROM pos_menu ORDER BY category, name'
  );
  res.json(rows.map(mapMenu));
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
  if (typeof b.imageDataUrl === 'string' && b.imageDataUrl.length > 0) {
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

app.get('/orders', authMiddleware, async (req, res) => {
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? '40'), 10) || 40));
  const { rows } = await db.query(
    `SELECT id, table_id, table_name, status, items, subtotal, discount, total, payment_method,
            is_member, promotion_applied, cash_received, created_at
     FROM pos_orders ORDER BY created_at DESC LIMIT $1`,
    [limit]
  );
  res.json(rows.map(mapOrder));
});

app.post('/orders', authMiddleware, async (req, res) => {
  const b = req.body ?? {};
  const tableId = b.tableId;
  if (!tableId) {
    res.status(400).json({ error: 'tableId required' });
    return;
  }

  const itemsStr = JSON.stringify(b.items ?? []);
  const promoStr = b.promotionApplied ? JSON.stringify(b.promotionApplied) : null;

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const orderRes = await client.query(
      `INSERT INTO pos_orders (
        table_id, table_name, status, items, subtotal, discount, total,
        payment_method, is_member, promotion_applied, cash_received
      ) VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10::jsonb,$11)
      RETURNING id, table_id, table_name, status, items, subtotal, discount, total, payment_method,
                is_member, promotion_applied, created_at`,
      [
        tableId,
        b.tableName ?? null,
        b.status ?? 'paid',
        itemsStr,
        b.subtotal ?? 0,
        b.discount ?? 0,
        b.total ?? 0,
        b.paymentMethod ?? null,
        isSqlite ? (b.isMember ? 1 : 0) : (b.isMember ?? false),
        promoStr,
        b.cashReceived ?? null,
      ]
    );
    await client.query(`UPDATE pos_tables SET status = $1, current_order_id = NULL WHERE id = $2`, [
      'available',
      tableId,
    ]);
    await client.query('COMMIT');
    res.status(201).json(mapOrder(orderRes.rows[0]));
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
  await migrateMenuImageUrl(db, isSqlite);
  await fs.mkdir(menuUploadDir, { recursive: true });
  app.use('/menu-images', express.static(menuUploadDir));
  await seedIfEmpty(db, isSqlite);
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
