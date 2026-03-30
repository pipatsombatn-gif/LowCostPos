import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import type { Db } from './dbTypes.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** รูปสต็อก (Unsplash — ใช้ใน POS ได้ตามสัญญาอนุญาตของ Unsplash) สลับตามรายการ */
const STOCK_FOOD_IMAGES = [
  'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&w=400&q=80',
  'https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&w=400&q=80',
  'https://images.unsplash.com/photo-1559056199-641a0ac8b55e?auto=format&w=400&q=80',
  'https://images.unsplash.com/photo-1563379926898-05f4575a45d8?auto=format&w=400&q=80',
  'https://images.unsplash.com/photo-1540189549336-e6e99c3679fe?auto=format&w=400&q=80',
  'https://images.unsplash.com/photo-1563805042-7684c019e1cb?auto=format&w=400&q=80',
  'https://images.unsplash.com/photo-1470337458703-46ad1756a187?auto=format&w=400&q=80',
  'https://images.unsplash.com/photo-1510812431401-41d2bd2722f3?auto=format&w=400&q=80',
  'https://images.unsplash.com/photo-1551218808-94e220e084d2?auto=format&w=400&q=80',
  'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&w=400&q=80',
  'https://images.unsplash.com/photo-1551024506-0bccd828d307?auto=format&w=400&q=80',
  'https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&w=400&q=80',
  'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&w=400&q=80',
  'https://images.unsplash.com/photo-1414235077428-338989a2e8c0?auto=format&w=400&q=80',
  'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&w=400&q=80',
  'https://images.unsplash.com/photo-1600891964092-4316c288032e?auto=format&w=400&q=80',
  'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&w=400&q=80',
  'https://images.unsplash.com/photo-1559339352-11d035aa65de?auto=format&w=400&q=80',
];

type Cat = 'Main' | 'Appetizer' | 'Drink' | 'Dessert' | 'Souvenir';

type RawRow = string[];

interface MenuRow {
  name: string;
  category: Cat;
  price: number;
  imageUrl: string;
}

function str(v: unknown): string {
  return String(v ?? '').trim();
}

function hashName(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function priceFor(category: Cat, name: string): number {
  const h = hashName(name);
  switch (category) {
    case 'Drink':
      return 65 + (h % 12) * 5;
    case 'Main':
      return 160 + (h % 22) * 10;
    case 'Appetizer':
      return 120 + (h % 10) * 10;
    case 'Dessert':
      return 110 + (h % 14) * 10;
    case 'Souvenir':
      return 150 + (h % 15) * 20;
    default:
      return 150;
  }
}

function pickImage(idx: number): string {
  return STOCK_FOOD_IMAGES[idx % STOCK_FOOD_IMAGES.length];
}

function parseDrinks(rows: RawRow[]): MenuRow[] {
  const out: MenuRow[] = [];
  let idx = 0;
  for (const row of rows) {
    const c0 = str(row[0]);
    if (c0.startsWith('H:')) continue;
    for (let j = 1; j < row.length; j++) {
      let name = str(row[j]);
      if (!name) continue;
      if (name === 'Pain Milk') name = 'Plain Milk';
      if (name === 'Giwi  Soda') name = 'Kiwi Soda';
      if (name === 'Lynchee  Soda') name = 'Lychee Soda';
      if (name === 'Capuucino  (H/C/F)') name = 'Cappuccino (H/C/F)';
      out.push({
        name,
        category: 'Drink',
        price: priceFor('Drink', name),
        imageUrl: pickImage(idx++),
      });
    }
  }
  return out;
}

function parseThai(rows: RawRow[]): MenuRow[] {
  const out: MenuRow[] = [];
  let section = '';
  let idx = 0;
  for (const row of rows) {
    const c0 = str(row[0]);
    const c1 = str(row[1]);
    if (!c0 && !c1) continue;
    if (c0 && c1) {
      section = c0;
      const cat: Cat = section === 'ยำ' ? 'Appetizer' : 'Main';
      out.push({ name: c1, category: cat, price: priceFor(cat, c1), imageUrl: pickImage(idx++) });
    } else if (c1) {
      const cat: Cat = section === 'ยำ' ? 'Appetizer' : 'Main';
      out.push({ name: c1, category: cat, price: priceFor(cat, c1), imageUrl: pickImage(idx++) });
    } else if (c0) {
      section = c0;
    }
  }
  return out;
}

function parseBrunch(rows: RawRow[]): MenuRow[] {
  const out: MenuRow[] = [];
  let group = '';
  let idx = 0;
  for (const row of rows) {
    const c0 = str(row[0]);
    const cells = row.slice(1).map((x) => str(x)).filter(Boolean);
    if (c0 === 'หมวด / ชื่อ') {
      for (const n of cells) {
        out.push({ name: n, category: 'Main', price: priceFor('Main', n), imageUrl: pickImage(idx++) });
      }
      group = '';
      continue;
    }
    if (c0 && cells.length) {
      for (const n of cells) {
        const name = `${c0} · ${n}`;
        out.push({ name, category: 'Main', price: priceFor('Main', name), imageUrl: pickImage(idx++) });
      }
      group = c0;
      continue;
    }
    if (c0 && !cells.length) {
      if (c0 !== 'Matcha') group = c0;
      continue;
    }
    if (!c0 && cells.length) {
      for (const n of cells) {
        let fixed = n;
        if (fixed === 'Cabonara') fixed = 'Carbonara';
        if (fixed === 'Seasame') fixed = 'Sesame';
        if (fixed === 'Black Seasame') fixed = 'Black Sesame';
        const full = group ? `${group} · ${fixed}` : fixed;
        out.push({
          name: full,
          category: 'Main',
          price: priceFor('Main', full),
          imageUrl: pickImage(idx++),
        });
      }
    }
  }
  return out;
}

function parseDessert(rows: RawRow[]): MenuRow[] {
  const out: MenuRow[] = [];
  let idx = 0;
  const extras = ['เค้กส้ม', 'ชีสเค้ก', 'พานาคอตต้า'];
  out.push({
    name: 'Tiramisu',
    category: 'Dessert',
    price: priceFor('Dessert', 'Tiramisu'),
    imageUrl: pickImage(idx++),
  });
  for (const n of extras) {
    out.push({ name: n, category: 'Dessert', price: priceFor('Dessert', n), imageUrl: pickImage(idx++) });
  }
  out.push({
    name: 'Tiramisu Matcha',
    category: 'Dessert',
    price: priceFor('Dessert', 'Tiramisu Matcha'),
    imageUrl: pickImage(idx++),
  });
  return out;
}

const WINE_ITEMS: string[] = [
  'Cabernet Sauvignon',
  'Shiraz (Syrah)',
  'Sauvignon Blanc',
  'Riesling (Off-Dry)',
  'Chardonnay (Oaked)',
  'Rosé',
  'Pinot Noir',
  'Sparkling Wine / Champagne',
  'House Wine (แก้ว)',
];

function parseWine(): MenuRow[] {
  return WINE_ITEMS.map((name, i) => ({
    name,
    category: 'Drink' as const,
    price: 220 + (i % 8) * 40,
    imageUrl: pickImage(40 + i),
  }));
}

function parseSouvenir(rows: RawRow[]): MenuRow[] {
  const out: MenuRow[] = [];
  let idx = 0;
  for (const row of rows) {
    for (const cell of row) {
      const name = str(cell).replace(/,\s*$/, '').trim();
      if (!name) continue;
      out.push({
        name,
        category: 'Souvenir',
        price: priceFor('Souvenir', name),
        imageUrl: pickImage(60 + idx++),
      });
    }
  }
  return out;
}

function loadRaw(): Record<string, RawRow[]> {
  const p = join(__dirname, '..', 'data', 'excel-raw.json');
  const raw = readFileSync(p, 'utf8');
  return JSON.parse(raw) as Record<string, RawRow[]>;
}

function buildMenuRows(): MenuRow[] {
  const data = loadRaw();
  const parts: MenuRow[] = [
    ...parseDrinks(data['เมนูเครื่องดื่ม'] ?? []),
    ...parseThai(data['Sheet3'] ?? []),
    ...parseBrunch(data['เมนู Brunch & Italian'] ?? []),
    ...parseDessert(data['Baked & Dessert'] ?? []),
    ...parseWine(),
    ...parseSouvenir(data['ของฝาก'] ?? []),
  ];
  const seen = new Set<string>();
  const deduped: MenuRow[] = [];
  for (const r of parts) {
    const key = r.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(r);
  }
  return deduped;
}

export async function seedExcelMenuImport(db: Db, isSqlite: boolean): Promise<void> {
  let rows: MenuRow[];
  try {
    rows = buildMenuRows();
  } catch (e) {
    console.warn('[excel-menu] skip import:', e instanceof Error ? e.message : e);
    return;
  }

  let added = 0;
  for (const m of rows) {
    const { rows: ex } = await db.query('SELECT 1 AS x FROM pos_menu WHERE name = $1 LIMIT 1', [m.name]);
    if (ex[0]) continue;

    const id = randomUUID();
    await db.query(
      isSqlite
        ? `INSERT INTO pos_menu (id, name, price, category, options, image_url) VALUES ($1,$2,$3,$4,$5,$6)`
        : `INSERT INTO pos_menu (id, name, price, category, options, image_url) VALUES ($1,$2,$3,$4,$5::jsonb,$6)`,
      [id, m.name, m.price, m.category, null, m.imageUrl]
    );
    added += 1;
  }
  if (added > 0) {
    console.log(`[excel-menu] imported ${added} menu rows from เมนูอาหาร.xlsx`);
  }
}
