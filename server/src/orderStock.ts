import { randomUUID } from 'node:crypto';
import type { DbClient } from './dbTypes.js';

export type OrderLineForStock = { menuItemId: string; quantity: number };

/** รวมจำนวนต่อเมนู (หลายบรรทัดในตะกร้าที่เป็นเมนูเดียวกัน) */
export function aggregateOrderLinesByMenuItem(rawItems: unknown): OrderLineForStock[] {
  if (!Array.isArray(rawItems)) return [];
  const map = new Map<string, number>();
  for (const x of rawItems) {
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    const mid = o.menuItemId ?? o.menu_item_id;
    const q = o.quantity;
    if (mid == null || mid === '') continue;
    const menuItemId = String(mid);
    const quantity = Number(q);
    if (!menuItemId || Number.isNaN(quantity) || quantity <= 0) continue;
    map.set(menuItemId, (map.get(menuItemId) ?? 0) + quantity);
  }
  return [...map.entries()].map(([menuItemId, quantity]) => ({ menuItemId, quantity }));
}

function dpuFromRow(r: Record<string, unknown>): number {
  const v = r.deduct_per_unit ?? r.dpu;
  const n = v != null && v !== '' ? Number(v) : 1;
  if (Number.isNaN(n) || n <= 0) return 1;
  return n;
}

/** ความต้องการสต็อกต่อเมนู × จำนวนที่ขาย — ถ้ามีสูตรใน pos_menu_recipe_lines ใช้สูตร; ไม่มีใช้แบบเดิม (inventory.menu_item_id + deduct_per_unit) */
async function needsForMenuPortion(
  client: DbClient,
  menuItemId: string,
  portionCount: number
): Promise<Array<{ invId: string; name: string; need: number }>> {
  const { rows: recipe } = await client.query(
    `SELECT r.inventory_item_id, r.qty_per_unit, i.name
     FROM pos_menu_recipe_lines r
     JOIN pos_inventory_items i ON i.id = r.inventory_item_id
     WHERE r.menu_item_id = $1`,
    [menuItemId]
  );
  if (recipe.length > 0) {
    return recipe
      .map((r) => {
        const qpu = Number(r.qty_per_unit);
        const need = (Number.isNaN(qpu) || qpu <= 0 ? 0 : qpu) * portionCount;
        return {
          invId: String(r.inventory_item_id),
          name: String(r.name ?? ''),
          need,
        };
      })
      .filter((x) => x.need > 0);
  }
  const { rows } = await client.query(
    `SELECT id, name, deduct_per_unit FROM pos_inventory_items WHERE menu_item_id = $1`,
    [menuItemId]
  );
  return rows
    .map((r) => ({
      invId: String(r.id),
      name: String(r.name ?? ''),
      need: dpuFromRow(r) * portionCount,
    }))
    .filter((x) => x.need > 0);
}

async function aggregateNeedsByInventory(
  client: DbClient,
  rawItems: unknown
): Promise<Map<string, { name: string; need: number }>> {
  const lines = aggregateOrderLinesByMenuItem(rawItems);
  const agg = new Map<string, { name: string; need: number }>();
  for (const { menuItemId, quantity } of lines) {
    const parts = await needsForMenuPortion(client, menuItemId, quantity);
    for (const p of parts) {
      const cur = agg.get(p.invId) ?? { name: p.name, need: 0 };
      cur.need += p.need;
      if (p.name) cur.name = p.name;
      agg.set(p.invId, cur);
    }
  }
  return agg;
}

/** คืน null ถ้าพอ — ข้อความ error ถ้าไม่พอ */
export async function validateStockForOrder(
  client: DbClient,
  rawItems: unknown
): Promise<string | null> {
  const agg = await aggregateNeedsByInventory(client, rawItems);
  for (const [invId, { name, need }] of agg) {
    const { rows } = await client.query('SELECT quantity FROM pos_inventory_items WHERE id = $1', [
      invId,
    ]);
    const have = Number(rows[0]?.quantity ?? 0);
    if (have < need) {
      const nm = name || 'สินค้า';
      return `สต็อกไม่พอ: ${nm} ต้องการ ${need} เหลือ ${have}`;
    }
  }
  return null;
}

/** ข้อความอธิบายว่าแต่ละวัตถุดิบถูกดึงจากเมนูใดในออเดอร์ (ให้ประวัติสอดคล้องกับบิล) */
async function describeSaleContributionsByInventory(
  client: DbClient,
  rawItems: unknown
): Promise<Map<string, string>> {
  const lines = aggregateOrderLinesByMenuItem(rawItems);
  const linesByInv = new Map<string, Set<string>>();
  for (const { menuItemId, quantity } of lines) {
    const { rows: mn } = await client.query('SELECT name FROM pos_menu WHERE id = $1', [menuItemId]);
    const menuName = String(mn[0]?.name ?? 'เมนู');
    const label = `${menuName} ×${quantity}`;
    const parts = await needsForMenuPortion(client, menuItemId, quantity);
    for (const p of parts) {
      if (p.need <= 0) continue;
      const set = linesByInv.get(p.invId) ?? new Set();
      set.add(label);
      linesByInv.set(p.invId, set);
    }
  }
  const out = new Map<string, string>();
  for (const [k, set] of linesByInv) {
    out.set(k, [...set].join(' · '));
  }
  return out;
}

export async function deductStockForPaidOrder(
  client: DbClient,
  orderId: string,
  rawItems: unknown,
  isSqlite: boolean
): Promise<void> {
  const agg = await aggregateNeedsByInventory(client, rawItems);
  const contrib = await describeSaleContributionsByInventory(client, rawItems);
  const updTime = isSqlite
    ? `UPDATE pos_inventory_items SET quantity = $1, updated_at = datetime('now') WHERE id = $2`
    : `UPDATE pos_inventory_items SET quantity = $1, updated_at = now() WHERE id = $2`;
  const shortOid = orderId.length > 10 ? `${orderId.slice(0, 8)}…` : orderId;
  for (const [invId, { need }] of agg) {
    if (need <= 0) continue;
    const { rows: cur } = await client.query('SELECT quantity FROM pos_inventory_items WHERE id = $1', [
      invId,
    ]);
    const prev = Number(cur[0]?.quantity ?? 0);
    const next = prev - need;
    const movId = randomUUID();
    const detail = contrib.get(invId);
    const note = detail
      ? `ขาย · ${detail} · ออเดอร์ ${shortOid}`
      : `ขาย POS · ออเดอร์ ${shortOid}`;
    await client.query(
      `INSERT INTO pos_inventory_movements (id, item_id, delta, quantity_after, reason, note, order_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [movId, invId, -need, next, 'sale', note, orderId]
    );
    await client.query(updTime, [next, invId]);
  }
}
