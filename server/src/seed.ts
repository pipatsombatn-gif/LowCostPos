import bcrypt from 'bcryptjs';
import type { Db } from './dbTypes.js';

const SOUVENIR_MENU = [
  { name: 'เสื้อยืดที่ระลึก Croco Hill', price: 290 },
  { name: 'กระเป๋าผ้า', price: 180 },
  { name: 'พวงกุญแจโลโก้', price: 120 },
  { name: 'แก้วน้ำที่ระลึก', price: 220 },
] as const;

export async function seedIfEmpty(db: Db, isSqlite: boolean) {
  const countSql = isSqlite
    ? 'SELECT COUNT(*) AS c FROM pos_users'
    : 'SELECT COUNT(*)::int AS c FROM pos_users';
  const { rows: uc } = await db.query(countSql);
  const c = Number((uc[0] as { c: unknown }).c);
  if (c > 0) return;

  const hash = await bcrypt.hash('000000', 10);
  await db.query(
    `INSERT INTO pos_users (username, password_hash, display_name) VALUES ($1, $2, $3)`,
    ['admin', hash, 'ผู้ดูแลระบบ']
  );

  /* [name, status, capacity, zone, layout_x, layout_y, floor] — % บนผัง: บน=ห้องอาหาร|โถงคาเฟ่ ล่าง=Terrace */
  const tables = [
    ['A1', 'available', 2, 'indoor', 14, 22, 2],
    ['A2', 'available', 2, 'indoor', 28, 22, 2],
    ['A3', 'available', 4, 'indoor', 18, 30, 2],
    ['A4', 'available', 4, 'indoor', 32, 30, 2],
    ['A5', 'available', 4, 'indoor', 14, 40, 2],
    ['A6', 'available', 6, 'indoor', 28, 40, 2],
    ['T1', 'available', 2, 'terrace', 32, 68, 2],
    ['T2', 'available', 4, 'terrace', 52, 68, 2],
    ['T3', 'available', 4, 'terrace', 38, 70, 3],
    ['T4', 'available', 4, 'terrace', 58, 70, 3],
    ['VIP 1', 'available', 8, 'vip', 74, 30, 3],
  ] as const;

  for (const [name, status, capacity, zone, lx, ly, fl] of tables) {
    await db.query(
      `INSERT INTO pos_tables (name, status, capacity, zone, layout_x, layout_y, floor) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [name, status, capacity, zone, lx, ly, fl]
    );
  }

  const menu = [
    {
      name: 'Pad Thai',
      price: 85,
      category: 'Main',
      options: [
        {
          name: 'ความเผ็ด',
          choices: [
            { name: 'ไม่เผ็ด', extraPrice: 0 },
            { name: 'เผ็ดน้อย', extraPrice: 0 },
            { name: 'เผ็ดมาก', extraPrice: 0 },
          ],
        },
        {
          name: 'เพิ่มเติม',
          choices: [
            { name: 'ไม่เพิ่ม', extraPrice: 0 },
            { name: 'ไข่ดาว', extraPrice: 10 },
            { name: 'ไข่เจียว', extraPrice: 15 },
          ],
        },
      ],
    },
    {
      name: 'Green Curry',
      price: 120,
      category: 'Main',
      options: [
        {
          name: 'ความเผ็ด',
          choices: [
            { name: 'เผ็ดน้อย', extraPrice: 0 },
            { name: 'เผ็ดกลาง', extraPrice: 0 },
            { name: 'เผ็ดมาก', extraPrice: 0 },
          ],
        },
        {
          name: 'เนื้อ',
          choices: [
            { name: 'ไก่', extraPrice: 0 },
            { name: 'หมู', extraPrice: 0 },
            { name: 'ทะเล', extraPrice: 40 },
          ],
        },
      ],
    },
    { name: 'Som Tum', price: 65, category: 'Appetizer', options: null },
    { name: 'Mango Sticky Rice', price: 95, category: 'Dessert', options: null },
    { name: 'Iced Tea', price: 35, category: 'Drink', options: null },
    { name: 'Singha Beer', price: 80, category: 'Drink', options: null },
    ...SOUVENIR_MENU.map((m) => ({
      name: m.name,
      price: m.price,
      category: 'Souvenir' as const,
      options: null,
    })),
  ];

  for (const m of menu) {
    const opt = m.options == null ? null : JSON.stringify(m.options);
    await db.query(
      isSqlite
        ? `INSERT INTO pos_menu (name, price, category, options) VALUES ($1,$2,$3,$4)`
        : `INSERT INTO pos_menu (name, price, category, options) VALUES ($1,$2,$3,$4::jsonb)`,
      [m.name, m.price, m.category, opt]
    );
  }

  const promos = [
    {
      name: 'Happy Hour -10%',
      type: 'percent',
      value: 10,
      active: true,
      member_only: false,
      time_windows: [{ start: '17:00', end: '20:00' }] as { start: string; end: string }[],
      days_of_week: null as number[] | null,
    },
    {
      name: 'สมาชิก Croco -5%',
      type: 'percent',
      value: 5,
      active: true,
      member_only: true,
      time_windows: null,
      days_of_week: null,
    },
  ];

  for (const p of promos) {
    if (isSqlite) {
      await db.query(
        `INSERT INTO pos_promotions (name, type, value, active, member_only, time_windows, days_of_week)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          p.name,
          p.type,
          p.value,
          p.active ? 1 : 0,
          p.member_only ? 1 : 0,
          p.time_windows ? JSON.stringify(p.time_windows) : null,
          p.days_of_week ? JSON.stringify(p.days_of_week) : null,
        ]
      );
    } else {
      await db.query(
        `INSERT INTO pos_promotions (name, type, value, active, member_only, time_windows, days_of_week)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)`,
        [p.name, p.type, p.value, p.active, p.member_only, p.time_windows, p.days_of_week]
      );
    }
  }
}

/**
 * เพิ่มรายการ Souvenir ทีละชื่อถ้ายังไม่มี (idempotent — รันทุกครั้งตอนสตาร์ท API)
 * แก้กรณี DB เดิม / image API เก่า ที่ยังไม่มีหมวดนี้ หรือนับหมวดผิดพลาด
 */
export async function seedSouvenirMenuIfEmpty(db: Db, isSqlite: boolean) {
  for (const m of SOUVENIR_MENU) {
    const checkSql = isSqlite
      ? `SELECT 1 AS x FROM pos_menu WHERE name = $1 LIMIT 1`
      : `SELECT 1 AS x FROM pos_menu WHERE name = $1 LIMIT 1`;
    const { rows } = await db.query(checkSql, [m.name]);
    if (rows[0]) continue;

    await db.query(
      isSqlite
        ? `INSERT INTO pos_menu (name, price, category, options) VALUES ($1,$2,'Souvenir',NULL)`
        : `INSERT INTO pos_menu (name, price, category, options) VALUES ($1,$2,'Souvenir',NULL)`,
      [m.name, m.price]
    );
  }
}

/** กรอบโซนบนผังเริ่มต้น (ต่อชั้น) — รันเมื่อยังไม่มีแถว */
export async function seedDefaultFloorZonesIfEmpty(db: Db, isSqlite: boolean) {
  const countSql = isSqlite
    ? 'SELECT COUNT(*) AS c FROM pos_floor_zones'
    : 'SELECT COUNT(*)::int AS c FROM pos_floor_zones';
  const { rows: zc } = await db.query(countSql);
  const zcount = Number((zc[0] as { c: unknown }).c);
  if (zcount > 0) return;

  const defaults: [number, string, number, number, number, number, number][] = [
    [2, 'ห้องอาหาร', 2, 13, 46, 34, 0],
    [2, 'โถงคาเฟ่', 52, 13, 46, 34, 1],
    [2, 'Terrace', 2, 50, 96, 46, 2],
    [3, 'ห้องอาหาร', 2, 13, 46, 34, 0],
    [3, 'โถงคาเฟ่', 52, 13, 46, 34, 1],
    [3, 'Terrace', 2, 50, 96, 46, 2],
  ];
  for (const [fl, label, x, y, w, h, so] of defaults) {
    await db.query(
      `INSERT INTO pos_floor_zones (floor, label, x, y, width, height, sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [fl, label, x, y, w, h, so]
    );
  }
}
