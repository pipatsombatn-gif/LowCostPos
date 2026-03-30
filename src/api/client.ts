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
  body: { layoutX?: number; layoutY?: number; floor?: number }
): Promise<TableRow> {
  return apiFetch(`/tables/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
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

/** แปลง path รูปจาก API เป็น URL โหลดได้ในเบราว์เซอร์ (รองรับ proxy /menu-images และพอร์ต dev) */
export function menuImageSrc(imageUrl: string | null | undefined): string {
  if (!imageUrl) return '';
  if (imageUrl.startsWith('http://') || imageUrl.startsWith('https://') || imageUrl.startsWith('data:')) {
    return imageUrl;
  }
  const p = imageUrl.startsWith('/') ? imageUrl : `/${imageUrl}`;
  if (typeof window !== 'undefined') {
    return `${window.location.origin}${p}`;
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
  return apiFetch('/menu');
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

export async function getOrders(limit = 40): Promise<
  {
    id: string;
    tableId: string;
    tableName?: string;
    status: string;
    items: unknown;
    subtotal: number;
    discount: number;
    total: number;
    paymentMethod?: string;
    isMember?: boolean;
    promotionApplied?: unknown;
    createdAt: string | null;
  }[]
> {
  return apiFetch(`/orders?limit=${limit}`);
}

export async function createOrder(body: Record<string, unknown>): Promise<unknown> {
  return apiFetch('/orders', { method: 'POST', body: JSON.stringify(body) });
}
