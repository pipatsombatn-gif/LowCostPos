import type { Db } from './dbTypes.js';

export type ReportMenuRow = {
  menuItemId: string;
  name: string;
  quantity: number;
  revenue: number;
};

export type HourBucket = { hour: number; orderCount: number };

export type ChannelTotals = {
  dine_in: { orders: number; total: number };
  delivery: { orders: number; total: number };
};

export type InsightsPayload = {
  range: { from: string; to: string };
  topMenus: ReportMenuRow[];
  ordersByHour: HourBucket[];
  byChannel: ChannelTotals;
  paidOrderCount: number;
};

function parseJsonItems(items: unknown): unknown[] {
  if (Array.isArray(items)) return items;
  if (typeof items === 'string') {
    try {
      const p = JSON.parse(items) as unknown;
      return Array.isArray(p) ? p : [];
    } catch {
      return [];
    }
  }
  return [];
}

function hourInBangkok(d: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    hour: 'numeric',
    hour12: false,
  }).formatToParts(d);
  const h = parts.find((p) => p.type === 'hour')?.value;
  return h != null ? parseInt(h, 10) : d.getUTCHours();
}

export async function computeOrderInsights(
  db: Db,
  fromIso: string,
  toIsoInclusive: string
): Promise<InsightsPayload> {
  const { rows } = await db.query(
    `SELECT items, total, created_at, order_channel
     FROM pos_orders
     WHERE status = 'paid' AND created_at >= $1 AND created_at <= $2`,
    [fromIso, toIsoInclusive]
  );

  const menuAgg = new Map<string, { name: string; quantity: number; revenue: number }>();
  const hourCounts = new Array(24).fill(0) as number[];
  const byChannel: ChannelTotals = {
    dine_in: { orders: 0, total: 0 },
    delivery: { orders: 0, total: 0 },
  };

  for (const row of rows) {
    const total = Number(row.total ?? 0);
    const ch = String(row.order_channel ?? 'dine_in');
    const bucket = ch === 'delivery' ? byChannel.delivery : byChannel.dine_in;
    bucket.orders += 1;
    bucket.total += total;

    const created = row.created_at
      ? row.created_at instanceof Date
        ? row.created_at
        : new Date(String(row.created_at))
      : new Date();
    const hr = hourInBangkok(created);
    if (hr >= 0 && hr < 24) hourCounts[hr] += 1;

    for (const line of parseJsonItems(row.items)) {
      if (!line || typeof line !== 'object') continue;
      const o = line as Record<string, unknown>;
      const mid = o.menuItemId ?? o.menu_item_id;
      if (mid == null || mid === '') continue;
      const menuItemId = String(mid);
      const q = Number(o.quantity);
      const quantity = Number.isNaN(q) || q <= 0 ? 0 : q;
      const rev = Number(o.totalPrice ?? o.total_price ?? 0);
      const name = String(o.name ?? '');
      const cur = menuAgg.get(menuItemId) ?? { name: name || menuItemId, quantity: 0, revenue: 0 };
      cur.quantity += quantity;
      cur.revenue += Number.isNaN(rev) ? 0 : rev;
      if (name) cur.name = name;
      menuAgg.set(menuItemId, cur);
    }
  }

  const topMenus = [...menuAgg.entries()]
    .map(([menuItemId, v]) => ({
      menuItemId,
      name: v.name,
      quantity: v.quantity,
      revenue: Math.round(v.revenue * 100) / 100,
    }))
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, 30);

  const ordersByHour: HourBucket[] = hourCounts.map((orderCount, hour) => ({ hour, orderCount }));

  return {
    range: { from: fromIso, to: toIsoInclusive },
    topMenus,
    ordersByHour,
    byChannel: {
      dine_in: {
        orders: byChannel.dine_in.orders,
        total: Math.round(byChannel.dine_in.total * 100) / 100,
      },
      delivery: {
        orders: byChannel.delivery.orders,
        total: Math.round(byChannel.delivery.total * 100) / 100,
      },
    },
    paidOrderCount: rows.length,
  };
}
