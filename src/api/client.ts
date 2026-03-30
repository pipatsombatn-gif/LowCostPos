const base = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') || 'http://localhost:4000';

function url(path: string): string {
  const p = path.startsWith('/') ? path : `/${path}`;
  return `${base}${p}`;
}

const TOKEN_KEY = 'croco_pos_token';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAuthToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (!(init?.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  const t = getToken();
  if (t) headers.set('Authorization', `Bearer ${t}`);

  let res: Response;
  try {
    res = await fetch(url(path), { ...init, headers });
  } catch (e) {
    const msg =
      e instanceof TypeError && (e.message === 'Failed to fetch' || e.message.includes('NetworkError'))
        ? 'ต่อ API ไม่ได้ — รัน `npm run dev:stack` (เปิด API พอร์ต 4000 + เว็บพอร์ต 3000; ใช้ SQLite อัตโนมัติ ไม่ต้อง Docker) หรือแยกเทอร์มินัล `npm run dev:api` แล้วค่อย `npm run dev`'
        : e instanceof Error
          ? e.message
          : String(e);
    throw new Error(msg);
  }

  const pNorm = path.replace(/\/+$/, '');
  const isLoginAttempt = pNorm.endsWith('/auth/login');
  const isRegisterAttempt = pNorm.endsWith('/auth/register');

  if (res.status === 401) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    if (!isLoginAttempt && !isRegisterAttempt) setAuthToken(null);
    throw new Error(err.error || 'ไม่ได้รับอนุญาต — ล็อกอินใหม่');
  }

  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || res.statusText || `HTTP ${res.status}`);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export type PosUser = { id: string; username: string; displayName: string };

export async function login(userId: string, password: string): Promise<{ token: string; user: PosUser }> {
  return apiFetch('/auth/login', { method: 'POST', body: JSON.stringify({ userId, password }) });
}

export async function register(body: {
  userId: string;
  password: string;
  displayName: string;
}): Promise<{ token: string; user: PosUser }> {
  return apiFetch('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      userId: body.userId.trim(),
      password: body.password,
      displayName: body.displayName.trim(),
    }),
  });
}

export async function me(): Promise<{ user: PosUser }> {
  return apiFetch('/auth/me');
}

export type TableRow = {
  id: string;
  name: string;
  status: string;
  capacity: number;
  currentOrderId?: string;
  zone?: string;
  layoutX?: number;
  layoutY?: number;
  floor?: number;
};

export async function getTables(): Promise<TableRow[]> {
  return apiFetch('/tables');
}

export async function patchTable(
  id: string,
  body: Partial<{
    layoutX: number;
    layoutY: number;
    floor: number;
    name: string;
    capacity: number;
    zone: string;
    status: string;
  }>
): Promise<TableRow> {
  return apiFetch(`/tables/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function createTable(body: {
  name: string;
  capacity: number;
  zone: string;
  floor: number;
}): Promise<TableRow> {
  return apiFetch('/tables', { method: 'POST', body: JSON.stringify(body) });
}

export async function deleteTable(id: string): Promise<void> {
  await apiFetch(`/tables/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export type FloorZone = {
  id: string;
  floor: number;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  sortOrder: number;
};

export async function getFloorZones(floor: 2 | 3): Promise<FloorZone[]> {
  return apiFetch(`/floor-zones?floor=${floor}`);
}

export async function createFloorZone(body: {
  floor: 2 | 3;
  label?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  sortOrder?: number;
}): Promise<FloorZone> {
  return apiFetch('/floor-zones', { method: 'POST', body: JSON.stringify(body) });
}

export async function patchFloorZone(
  id: string,
  body: Partial<{
    label: string;
    x: number;
    y: number;
    width: number;
    height: number;
    floor: number;
    sortOrder: number;
  }>
): Promise<FloorZone> {
  return apiFetch(`/floor-zones/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function deleteFloorZone(id: string): Promise<void> {
  await apiFetch(`/floor-zones/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export type FloorBlockKind = 'counter' | 'walkway' | 'other';

export type FloorBlock = {
  id: string;
  floor: number;
  label: string;
  kind: FloorBlockKind;
  x: number;
  y: number;
  width: number;
  height: number;
  sortOrder: number;
};

export async function getFloorBlocks(floor: 2 | 3): Promise<FloorBlock[]> {
  return apiFetch(`/floor-blocks?floor=${floor}`);
}

export async function createFloorBlock(body: {
  floor: 2 | 3;
  kind?: FloorBlockKind;
  label?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  sortOrder?: number;
}): Promise<FloorBlock> {
  return apiFetch('/floor-blocks', { method: 'POST', body: JSON.stringify(body) });
}

export async function patchFloorBlock(
  id: string,
  body: Partial<{
    label: string;
    kind: FloorBlockKind;
    x: number;
    y: number;
    width: number;
    height: number;
    floor: number;
    sortOrder: number;
  }>
): Promise<FloorBlock> {
  return apiFetch(`/floor-blocks/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function deleteFloorBlock(id: string): Promise<void> {
  await apiFetch(`/floor-blocks/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** แปลง path รูปจาก API เป็น URL โหลดได้ในเบราว์เซอร์ (รองรับ proxy /menu-images และพอร์ต dev) */
export function menuImageSrc(imageUrl: string | null | undefined, cacheEpoch?: number): string {
  if (!imageUrl) return '';
  if (imageUrl.startsWith('http://') || imageUrl.startsWith('https://') || imageUrl.startsWith('data:')) {
    return imageUrl;
  }
  const p = imageUrl.startsWith('/') ? imageUrl : `/${imageUrl}`;
  if (typeof window !== 'undefined') {
    let url = `${window.location.origin}${p}`;
    if (cacheEpoch != null && cacheEpoch > 0 && p.includes('/menu-images/')) {
      url += `${url.includes('?') ? '&' : '?'}_v=${cacheEpoch}`;
    }
    return url;
  }
  return p;
}

export type MenuRow = {
  id: string;
  name: string;
  price: number;
  category: string;
  options?: unknown;
  imageUrl?: string | null;
};

export async function getMenu(): Promise<MenuRow[]> {
  const rows = await apiFetch<Record<string, unknown>[]>('/menu');
  return rows.map((r) => ({
    ...r,
    imageUrl: (r.imageUrl ?? r.image_url) as string | null | undefined,
  })) as MenuRow[];
}

export async function createMenu(body: {
  name: string;
  price: number;
  category: string;
  imageDataUrl?: string;
  options?: unknown;
}): Promise<MenuRow> {
  return apiFetch('/menu', { method: 'POST', body: JSON.stringify(body) });
}

export async function patchMenu(
  id: string,
  body: Partial<{
    name: string;
    price: number;
    category: string;
    imageDataUrl: string;
    clearImage: boolean;
    options: unknown;
  }>
): Promise<MenuRow> {
  return apiFetch(`/menu/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export type MenuRecipeLine = {
  id: string;
  inventoryItemId: string;
  inventoryName: string;
  unit: string;
  qtyPerUnit: number;
};

export async function getMenuRecipe(menuId: string): Promise<MenuRecipeLine[]> {
  return apiFetch(`/menu/${encodeURIComponent(menuId)}/recipe`);
}

export async function putMenuRecipe(
  menuId: string,
  body: { lines: { inventoryItemId: string; qtyPerUnit: number }[] }
): Promise<MenuRecipeLine[]> {
  return apiFetch(`/menu/${encodeURIComponent(menuId)}/recipe`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export async function getPromotions(): Promise<
  {
    id: string;
    name: string;
    type: string;
    value: number;
    active: boolean;
    memberOnly?: boolean;
    timeWindows?: { start: string; end: string }[];
    daysOfWeek?: number[];
  }[]
> {
  return apiFetch('/promotions');
}

export type OrderRow = {
  id: string;
  tableId: string | null;
  tableName?: string;
  status: string;
  items: unknown;
  subtotal: number;
  discount: number;
  total: number;
  paymentMethod?: string;
  isMember?: boolean;
  promotionApplied?: unknown;
  /** หน้าร้าน / เดลิเวอรี */
  orderChannel?: 'dine_in' | 'delivery';
  createdAt: string | null;
};

export async function getOrders(limit = 40): Promise<OrderRow[]> {
  return apiFetch(`/orders?limit=${limit}`);
}

export async function getOrder(id: string): Promise<OrderRow> {
  return apiFetch(`/orders/${encodeURIComponent(id)}`);
}

export async function patchOrder(id: string, body: Record<string, unknown>): Promise<OrderRow> {
  return apiFetch(`/orders/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function createOrder(body: Record<string, unknown>): Promise<OrderRow> {
  return apiFetch('/orders', { method: 'POST', body: JSON.stringify(body) });
}

export type InventoryItem = {
  id: string;
  name: string;
  sku: string | null;
  unit: string;
  quantity: number;
  reorderLevel: number;
  costPerUnit: number | null;
  menuItemId: string | null;
  /** จำนวนที่หักจากสต็อกต่อ 1 หน่วยเมนูที่เชื่อม (ค่าเริ่มต้น 1) */
  deductPerUnit: number;
  notes: string;
  updatedAt: string | null;
  lowStock: boolean;
};

export type InventoryMovement = {
  id: string;
  itemId: string;
  orderId?: string | null;
  orderTableName?: string | null;
  orderTotal?: number | null;
  delta: number;
  quantityAfter: number;
  reason: string;
  note: string;
  createdAt: string | null;
};

export async function getInventory(): Promise<InventoryItem[]> {
  return apiFetch('/inventory');
}

export async function createInventoryItem(body: {
  name: string;
  unit?: string;
  sku?: string | null;
  quantity?: number;
  reorderLevel?: number;
  costPerUnit?: number | null;
  menuItemId?: string | null;
  deductPerUnit?: number;
  notes?: string;
}): Promise<InventoryItem> {
  return apiFetch('/inventory', { method: 'POST', body: JSON.stringify(body) });
}

export async function patchInventoryItem(
  id: string,
  body: Partial<{
    name: string;
    unit: string;
    sku: string | null;
    reorderLevel: number;
    costPerUnit: number | null;
    menuItemId: string | null;
    deductPerUnit: number;
    notes: string;
  }>
): Promise<InventoryItem> {
  return apiFetch(`/inventory/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function deleteInventoryItem(id: string): Promise<void> {
  await apiFetch(`/inventory/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function adjustInventoryStock(
  id: string,
  body: { delta: number; reason: string; note?: string }
): Promise<InventoryItem> {
  return apiFetch(`/inventory/${encodeURIComponent(id)}/adjust`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function getInventoryMovements(id: string, limit = 40): Promise<InventoryMovement[]> {
  return apiFetch(`/inventory/${encodeURIComponent(id)}/movements?limit=${limit}`);
}

export type ReportInsights = {
  range: { from: string; to: string };
  topMenus: { menuItemId: string; name: string; quantity: number; revenue: number }[];
  ordersByHour: { hour: number; orderCount: number }[];
  byChannel: {
    dine_in: { orders: number; total: number };
    delivery: { orders: number; total: number };
  };
  paidOrderCount: number;
};

export async function getReportInsights(params: { from: string; to: string }): Promise<ReportInsights> {
  const q = new URLSearchParams({ from: params.from, to: params.to });
  return apiFetch(`/reports/insights?${q}`);
}
