import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Utensils,
  History,
  LogOut,
  Plus,
  Minus,
  XCircle,
  CreditCard,
  Banknote,
  Table as TableIcon,
  Menu as MenuIcon,
  LayoutGrid,
  List,
  WifiOff,
  Wifi,
  Tag,
  UserCircle,
  UserPlus,
  Pencil,
  Trash2,
  Package,
  ChefHat,
  Truck,
  Store,
  Printer,
  BarChart3,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import * as api from './api/client';
import { setAuthToken } from './api/client';
import type { PosUser } from './api/client';
import { cn, formatCurrency } from './lib/utils';

function pinDigits(value: string, maxLen: number): string {
  return value.replace(/\D/g, '').slice(0, maxLen);
}
import { motion, AnimatePresence } from 'motion/react';
import { FloorPlan, ZONE_DISPLAY } from './components/FloorPlan';
import type { FloorTable } from './components/FloorPlan';
import { MenuOptionsModal, unitPriceWithOptions, type MenuItemWithOptions } from './components/MenuOptionsModal';
import { MenuEditModal, type MenuFormPayload } from './components/MenuEditModal';
import { TableFormModal, type TableFormPayload } from './components/TableFormModal';
import { InventoryPanel } from './components/InventoryPanel';
import { ReportsPanel } from './components/ReportsPanel';
import { openReceiptPrint } from './lib/receiptPrint';
import { QrScanPromptPay } from './components/QrScanPromptPay';
import {
  computePromotionDiscount,
  DEFAULT_PROMOTIONS,
  type PromotionRule,
} from './lib/promotions';

interface Table {
  id: string;
  name: string;
  status: 'available' | 'occupied' | 'reserved';
  capacity: number;
  currentOrderId?: string;
  zone?: string;
  layoutX?: number;
  layoutY?: number;
  floor?: number;
  x?: number;
  y?: number;
}

type MenuItem = MenuItemWithOptions;

interface OrderItem {
  lineId: string;
  menuItemId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  selectedOptions: Record<string, string>;
  totalPrice: number;
  /** จากเมนูตอนเพิ่มลงตะกร้า — ใช้ตรวจ Souvenir */
  category?: string;
}

interface OrderDoc {
  id: string;
  tableId: string | null;
  tableName?: string;
  status: 'pending' | 'paid' | 'cancelled';
  items: OrderItem[];
  subtotal: number;
  discount: number;
  total: number;
  paymentMethod?: 'cash' | 'promptpay';
  isMember?: boolean;
  promotionApplied?: { id: string; name: string; amount: number }[];
  orderChannel?: 'dine_in' | 'delivery';
  createdAt: string | null;
}

const CATEGORIES = ['All', 'Main', 'Appetizer', 'Drink', 'Dessert', 'Souvenir'] as const;

const CATEGORY_TAB_LABEL: Record<(typeof CATEGORIES)[number], string> = {
  All: 'ทั้งหมด',
  Main: 'Main',
  Appetizer: 'Appetizer',
  Drink: 'Drink',
  Dessert: 'Dessert',
  Souvenir: 'Souvenir · ของที่ระลึก',
};

function optionsKey(selected: Record<string, string>): string {
  return JSON.stringify(
    Object.keys(selected)
      .sort()
      .map((k) => [k, selected[k]])
  );
}

function newLineId(): string {
  return crypto.randomUUID?.() ?? `L${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function tablesFromApiRows(rows: api.TableRow[]): Table[] {
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    status: row.status as Table['status'],
    capacity: row.capacity,
    currentOrderId: row.currentOrderId,
    zone: row.zone,
    layoutX: row.layoutX,
    layoutY: row.layoutY,
    floor: row.floor === 3 ? 3 : 2,
  }));
}

function orderRowToDoc(row: api.OrderRow): OrderDoc {
  return {
    id: row.id,
    tableId: row.tableId ?? null,
    tableName: row.tableName,
    status: row.status as OrderDoc['status'],
    items: Array.isArray(row.items) ? (row.items as OrderItem[]) : [],
    subtotal: row.subtotal,
    discount: row.discount,
    total: row.total,
    paymentMethod: row.paymentMethod as OrderDoc['paymentMethod'],
    isMember: row.isMember,
    promotionApplied: row.promotionApplied as OrderDoc['promotionApplied'],
    orderChannel: row.orderChannel === 'delivery' ? 'delivery' : 'dine_in',
    createdAt: row.createdAt,
  };
}

export default function App() {
  const [user, setUser] = useState<PosUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'tables' | 'menu' | 'history' | 'inventory'>('tables');
  const [historySubTab, setHistorySubTab] = useState<'orders' | 'reports'>('orders');
  const [tableView, setTableView] = useState<'floor' | 'list'>('floor');
  const [tables, setTables] = useState<Table[]>([]);
  const [floorZones, setFloorZones] = useState<api.FloorZone[]>([]);
  const [floorBlocks, setFloorBlocks] = useState<api.FloorBlock[]>([]);
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [promotions, setPromotions] = useState<PromotionRule[]>([]);
  const [ordersHistory, setOrdersHistory] = useState<OrderDoc[]>([]);
  const [inventory, setInventory] = useState<api.InventoryItem[]>([]);
  const [selectedTable, setSelectedTable] = useState<Table | null>(null);
  const [activeFloor, setActiveFloor] = useState<2 | 3>(2);
  const [editLayout, setEditLayout] = useState(false);
  const [floorEditTool, setFloorEditTool] = useState<'tables' | 'zones' | 'blocks'>('tables');
  const [cart, setCart] = useState<OrderItem[]>([]);
  /** บิลเปิด (pending) ของโต๊ะที่เลือก — รายการที่ส่งครัวแล้ว */
  const [openOrder, setOpenOrder] = useState<OrderDoc | null>(null);
  const [showPayment, setShowPayment] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'promptpay'>('cash');
  const [checkoutChannel, setCheckoutChannel] = useState<'dine_in' | 'delivery'>('dine_in');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [optionsItem, setOptionsItem] = useState<MenuItem | null>(null);
  const [isMember, setIsMember] = useState(false);
  const [cashReceived, setCashReceived] = useState('');
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [loginUserId, setLoginUserId] = useState('admin');
  const [loginPass, setLoginPass] = useState('000000');
  const [showRegister, setShowRegister] = useState(false);
  const [regUserId, setRegUserId] = useState('');
  const [regDisplayName, setRegDisplayName] = useState('');
  const [regPass, setRegPass] = useState('');
  const [regPass2, setRegPass2] = useState('');
  const [regError, setRegError] = useState<string | null>(null);
  const [regBusy, setRegBusy] = useState(false);
  const [menuEditMode, setMenuEditMode] = useState(false);
  const [menuEditModalOpen, setMenuEditModalOpen] = useState(false);
  const [menuEditModalMode, setMenuEditModalMode] = useState<'create' | 'edit'>('create');
  const [menuEditTarget, setMenuEditTarget] = useState<MenuItem | null>(null);
  const [menuFormBusy, setMenuFormBusy] = useState(false);
  const [stockForMenuEdit, setStockForMenuEdit] = useState<api.InventoryItem[]>([]);
  const [tableFormOpen, setTableFormOpen] = useState(false);
  const [tableFormMode, setTableFormMode] = useState<'create' | 'edit'>('create');
  const [tableFormTarget, setTableFormTarget] = useState<Table | null>(null);
  const [tableFormBusy, setTableFormBusy] = useState(false);
  /** ป้องกัน poll ที่เริ่มก่อนบันทึกเมนูแล้วกลับมาช้า — ทับ imageUrl / รายการเมนูที่เพิ่งอัปเดต */
  const dataPollGenRef = useRef(0);
  /** เพิ่มเมื่อลายเซ็นรูปเมนู (id+imageUrl) เปลี่ยน — บังคับเบราว์เซอร์โหลด /menu-images/ ใหม่ ไม่ใช้แคชเก่า */
  const menuImagesSigRef = useRef('');
  const [menuImageEpoch, setMenuImageEpoch] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!api.getToken()) {
        setLoading(false);
        return;
      }
      try {
        const { user: u } = await api.me();
        if (!cancelled) setUser(u);
      } catch {
        setAuthToken(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const up = () => setIsOnline(true);
    const down = () => setIsOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  const applyMenuFromApi = useCallback((m: MenuItem[]) => {
    const sig = m.map((x) => `${x.id}:${x.imageUrl ?? ''}`).join('|');
    if (sig !== menuImagesSigRef.current) {
      menuImagesSigRef.current = sig;
      setMenuImageEpoch((e) => e + 1);
    }
    setMenu(m);
  }, []);

  useEffect(() => {
    if (!user) return;
    let alive = true;
    const pollMs =
      activeTab === 'menu' || activeTab === 'inventory' ? 2000 : 3000;
    const tick = async () => {
      const snapshot = ++dataPollGenRef.current;
      try {
        const loadInv = activeTab === 'inventory';
        const [t, m, p, o, z, bl, inv] = await Promise.all([
          api.getTables(),
          api.getMenu(),
          api.getPromotions(),
          api.getOrders(40),
          api.getFloorZones(activeFloor),
          api.getFloorBlocks(activeFloor),
          loadInv ? api.getInventory() : Promise.resolve(null),
        ]);
        if (!alive || snapshot !== dataPollGenRef.current) return;
        setIsOnline(true);
        setFloorZones(z);
        setFloorBlocks(bl);
        setTables(tablesFromApiRows(t));
        applyMenuFromApi(m as MenuItem[]);
        if (loadInv && inv) setInventory(inv);
        setPromotions(p as PromotionRule[]);
        setOrdersHistory(o.map((row) => orderRowToDoc(row)));
      } catch {
        if (alive) setIsOnline(false);
      }
    };
    void tick();
    const id = setInterval(tick, pollMs);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [user, activeFloor, activeTab, applyMenuFromApi]);

  useEffect(() => {
    if (!editLayout) setFloorEditTool('tables');
  }, [editLayout]);

  useEffect(() => {
    if (activeTab !== 'menu') {
      setMenuEditMode(false);
      setMenuEditModalOpen(false);
      setMenuEditTarget(null);
    }
  }, [activeTab]);

  useEffect(() => {
    if (!menuEditModalOpen || !user) return;
    let cancelled = false;
    void api
      .getInventory()
      .then((rows) => {
        if (!cancelled) setStockForMenuEdit(rows);
      })
      .catch(() => {
        if (!cancelled) setStockForMenuEdit([]);
      });
    return () => {
      cancelled = true;
    };
  }, [menuEditModalOpen, user]);

  const refreshTables = useCallback(async () => {
    dataPollGenRef.current += 1;
    const t = await api.getTables();
    setTables(tablesFromApiRows(t));
  }, []);

  const handleDeleteTable = useCallback(
    async (tbl: Table) => {
      if (!confirm(`ลบโต๊ะ "${tbl.name}"?`)) return;
      try {
        await api.deleteTable(tbl.id);
        setSelectedTable((s) => (s?.id === tbl.id ? null : s));
        await refreshTables();
      } catch (e) {
        alert(e instanceof Error ? e.message : String(e));
      }
    },
    [refreshTables]
  );

  const handleTableFormSubmit = useCallback(
    async (id: string | null, payload: TableFormPayload) => {
      setTableFormBusy(true);
      try {
        if (id) {
          await api.patchTable(id, {
            name: payload.name,
            capacity: payload.capacity,
            zone: payload.zone,
            floor: payload.floor,
            ...(payload.status != null ? { status: payload.status } : {}),
          });
        } else {
          await api.createTable({
            name: payload.name,
            capacity: payload.capacity,
            zone: payload.zone,
            floor: payload.floor,
          });
        }
        await refreshTables();
        setTableFormOpen(false);
        setTableFormTarget(null);
      } catch (e) {
        const m = e instanceof Error ? e.message : String(e);
        if (/404|not found/i.test(m)) {
          throw new Error(
            'API ยังไม่รองรับการเพิ่มโต๊ะ (image เก่า) — รัน: docker compose build api --no-cache แล้ว docker compose up -d'
          );
        }
        throw e;
      } finally {
        setTableFormBusy(false);
      }
    },
    [refreshTables]
  );

  const handleMenuFormSubmit = useCallback(async (id: string | null, payload: MenuFormPayload) => {
    setMenuFormBusy(true);
    try {
      let menuId = id;
      if (id) {
        await api.patchMenu(id, {
          name: payload.name,
          price: payload.price,
          category: payload.category,
          ...(payload.imageDataUrl ? { imageDataUrl: payload.imageDataUrl } : {}),
          ...(payload.clearImage ? { clearImage: true } : {}),
        });
      } else {
        const created = await api.createMenu({
          name: payload.name,
          price: payload.price,
          category: payload.category,
          ...(payload.imageDataUrl ? { imageDataUrl: payload.imageDataUrl } : {}),
        });
        menuId = created.id;
      }
      if (menuId) {
        await api.putMenuRecipe(menuId, { lines: payload.recipeLines ?? [] });
      }
      dataPollGenRef.current += 1;
      const m = await api.getMenu();
      applyMenuFromApi(m as MenuItem[]);
      setMenuEditModalOpen(false);
      setMenuEditTarget(null);
    } finally {
      setMenuFormBusy(false);
    }
  }, [applyMenuFromApi]);

  const promoRules = promotions.length > 0 ? promotions : DEFAULT_PROMOTIONS;

  const liveTableOrderId = useMemo(() => {
    if (!selectedTable) return undefined;
    return tables.find((t) => t.id === selectedTable.id)?.currentOrderId;
  }, [tables, selectedTable?.id]);

  const combinedLineItems = useMemo(
    () => [...(openOrder?.items ?? []), ...cart],
    [openOrder?.items, cart]
  );

  /** ชำระได้โดยไม่เลือกโต๊ะ: ตะกร้ามีแต่ Souvenir และไม่มีบิลเปิดค้างโต๊ะ */
  const isSouvenirOnlyCheckout = useMemo(() => {
    if (openOrder) return false;
    if (cart.length === 0) return false;
    return cart.every((line) => {
      const cat = line.category ?? menu.find((m) => m.id === line.menuItemId)?.category;
      return cat === 'Souvenir';
    });
  }, [openOrder, cart, menu]);

  const cartSubtotal = useMemo(
    () => combinedLineItems.reduce((sum, i) => sum + i.totalPrice, 0),
    [combinedLineItems]
  );

  const { discount: promoDiscount, applied: promoApplied } = useMemo(
    () => computePromotionDiscount(cartSubtotal, promoRules, new Date(), isMember),
    [cartSubtotal, promoRules, isMember]
  );

  const orderTotal = Math.max(0, cartSubtotal - promoDiscount);

  useEffect(() => {
    if (!selectedTable) return;
    const tid = selectedTable.id;
    const live = tables.find((t) => t.id === tid);
    if (!live) {
      setSelectedTable(null);
      setOpenOrder(null);
      return;
    }
    setSelectedTable((prev) => {
      if (!prev || prev.id !== tid) return prev;
      if (prev.currentOrderId === live.currentOrderId && prev.status === live.status) return prev;
      return live;
    });
  }, [tables, selectedTable?.id]);

  useEffect(() => {
    let cancelled = false;
    if (!liveTableOrderId) {
      setOpenOrder(null);
      return;
    }
    (async () => {
      try {
        const row = await api.getOrder(liveTableOrderId);
        if (cancelled) return;
        if (row.status !== 'pending') {
          setOpenOrder(null);
          return;
        }
        setOpenOrder(orderRowToDoc(row));
      } catch {
        if (!cancelled) setOpenOrder(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [liveTableOrderId]);

  const floorTables: FloorTable[] = useMemo(
    () =>
      tables
        .filter((t) => (t.floor ?? 2) === activeFloor)
        .map((t) => ({
          id: t.id,
          name: t.name,
          status: t.status,
          capacity: t.capacity,
          zone: t.zone ?? 'indoor',
          layoutX: t.layoutX ?? (typeof t.x === 'number' ? Math.min(90, (t.x / 600) * 100) : 50),
          layoutY: t.layoutY ?? (typeof t.y === 'number' ? Math.min(90, (t.y / 400) * 100) : 50),
          floor: t.floor ?? 2,
        })),
    [tables, activeFloor]
  );

  const handleTableLayoutCommit = useCallback((id: string, layoutX: number, layoutY: number) => {
    setTables((prev) =>
      prev.map((t) => (t.id === id ? { ...t, layoutX, layoutY } : t))
    );
    void api.patchTable(id, { layoutX, layoutY }).catch(() => {
      /* polling จะซิงค์กลับ */
    });
  }, []);

  const handleFloorZoneCreate = useCallback(
    async (r: { x: number; y: number; width: number; height: number }) => {
      const created = await api.createFloorZone({ floor: activeFloor, ...r });
      setFloorZones((prev) => [...prev, created]);
    },
    [activeFloor]
  );

  const handleFloorZoneUpdate = useCallback(
    async (
      id: string,
      patch: Partial<{ label: string; x: number; y: number; width: number; height: number }>
    ) => {
      const updated = await api.patchFloorZone(id, patch);
      setFloorZones((prev) => prev.map((x) => (x.id === id ? updated : x)));
    },
    []
  );

  const handleFloorZoneDelete = useCallback(async (id: string) => {
    await api.deleteFloorZone(id);
    setFloorZones((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const handleFloorBlockCreate = useCallback(
    async (r: {
      x: number;
      y: number;
      width: number;
      height: number;
      kind: api.FloorBlockKind;
    }) => {
      const created = await api.createFloorBlock({ floor: activeFloor, ...r });
      setFloorBlocks((prev) => [...prev, created]);
    },
    [activeFloor]
  );

  const handleFloorBlockUpdate = useCallback(
    async (
      id: string,
      patch: Partial<{
        label: string;
        kind: api.FloorBlockKind;
        x: number;
        y: number;
        width: number;
        height: number;
      }>
    ) => {
      const updated = await api.patchFloorBlock(id, patch);
      setFloorBlocks((prev) => prev.map((x) => (x.id === id ? updated : x)));
    },
    []
  );

  const handleFloorBlockDelete = useCallback(async (id: string) => {
    await api.deleteFloorBlock(id);
    setFloorBlocks((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const addLineToCart = useCallback((item: MenuItem, selected: Record<string, string>) => {
    const unit = unitPriceWithOptions(item.price, item.options, selected);
    const key = optionsKey(selected);
    setCart((prev) => {
      const existing = prev.find(
        (i) => i.menuItemId === item.id && optionsKey(i.selectedOptions) === key
      );
      if (existing) {
        return prev.map((i) =>
          i.lineId === existing.lineId
            ? {
                ...i,
                quantity: i.quantity + 1,
                totalPrice: (i.quantity + 1) * i.unitPrice,
              }
            : i
        );
      }
      return [
        ...prev,
        {
          lineId: newLineId(),
          menuItemId: item.id,
          name: item.name,
          category: item.category,
          quantity: 1,
          unitPrice: unit,
          selectedOptions: selected,
          totalPrice: unit,
        },
      ];
    });
  }, []);

  const requestAddMenuItem = (item: MenuItem) => {
    if (item.options && item.options.length > 0) {
      setOptionsItem(item);
      return;
    }
    addLineToCart(item, {});
  };

  const updateQuantity = (lineId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => {
          if (i.lineId !== lineId) return i;
          const newQty = Math.max(0, i.quantity + delta);
          return { ...i, quantity: newQty, totalPrice: newQty * i.unitPrice };
        })
        .filter((i) => i.quantity > 0)
    );
  };

  const handleSendToKitchen = useCallback(async () => {
    if (!selectedTable || cart.length === 0) return;
    const sub = cart.reduce((s, i) => s + i.totalPrice, 0);
    const { discount, applied } = computePromotionDiscount(sub, promoRules, new Date(), isMember);
    const total = Math.max(0, sub - discount);
    try {
      if (selectedTable.currentOrderId) {
        const existing = openOrder?.items ?? [];
        const merged = [...existing, ...cart];
        const msub = merged.reduce((s, i) => s + i.totalPrice, 0);
        const md = computePromotionDiscount(msub, promoRules, new Date(), isMember);
        const mtot = Math.max(0, msub - md.discount);
        const updated = await api.patchOrder(selectedTable.currentOrderId, {
          appendItems: cart,
          subtotal: msub,
          discount: md.discount,
          total: mtot,
          promotionApplied: md.applied,
          isMember,
        });
        setOpenOrder(orderRowToDoc(updated));
      } else {
        const created = await api.createOrder({
          tableId: selectedTable.id,
          tableName: selectedTable.name,
          status: 'pending',
          items: cart,
          subtotal: sub,
          discount,
          total,
          promotionApplied: applied,
          isMember,
        });
        const doc = orderRowToDoc(created);
        setOpenOrder(doc);
        setSelectedTable((prev) =>
          prev && prev.id === selectedTable.id
            ? { ...prev, currentOrderId: doc.id, status: 'occupied' }
            : prev
        );
      }
      setCart([]);
      dataPollGenRef.current += 1;
      const t = await api.getTables();
      setTables(tablesFromApiRows(t));
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    }
  }, [selectedTable, cart, promoRules, isMember, openOrder?.items]);

  const handleCheckout = async () => {
    if (!selectedTable && !isSouvenirOnlyCheckout) return;

    let tabDoc = openOrder;
    if (selectedTable) {
      if (selectedTable.currentOrderId && (!tabDoc || tabDoc.id !== selectedTable.currentOrderId)) {
        try {
          const row = await api.getOrder(selectedTable.currentOrderId);
          if (row.status === 'pending') tabDoc = orderRowToDoc(row);
        } catch {
          alert('โหลดบิลโต๊ะไม่สำเร็จ — ลองใหม่');
          return;
        }
      }
    }

    const merged: OrderItem[] = [...(tabDoc?.items ?? []), ...cart];
    if (merged.length === 0) return;

    const subtotal = merged.reduce((sum, i) => sum + i.totalPrice, 0);
    const { discount: payDiscount, applied: payApplied } = computePromotionDiscount(
      subtotal,
      promoRules,
      new Date(),
      isMember
    );
    const payTotal = Math.max(0, subtotal - payDiscount);

    if (paymentMethod === 'cash') {
      const received = parseFloat(cashReceived.replace(/,/g, '')) || 0;
      if (received < payTotal) {
        alert(`รับเงินไม่พอ — ต้องชำระอย่างน้อย ${formatCurrency(payTotal)}`);
        return;
      }
    }

    try {
      let saved: api.OrderRow | null = null;
      if (tabDoc && tabDoc.status === 'pending' && selectedTable && selectedTable.currentOrderId === tabDoc.id) {
        saved = await api.patchOrder(tabDoc.id, {
          status: 'paid',
          items: merged,
          subtotal,
          discount: payDiscount,
          total: payTotal,
          promotionApplied: payApplied,
          isMember,
          paymentMethod,
          cashReceived: paymentMethod === 'cash' ? parseFloat(cashReceived.replace(/,/g, '')) || 0 : null,
          orderChannel: checkoutChannel,
        });
      } else if (!tabDoc && selectedTable && !selectedTable.currentOrderId) {
        saved = await api.createOrder({
          tableId: selectedTable.id,
          tableName: selectedTable.name,
          status: 'paid',
          items: merged,
          subtotal,
          discount: payDiscount,
          promotionApplied: payApplied,
          isMember,
          total: payTotal,
          paymentMethod,
          cashReceived: paymentMethod === 'cash' ? parseFloat(cashReceived.replace(/,/g, '')) || 0 : null,
          orderChannel: checkoutChannel,
        });
      } else if (!tabDoc && !selectedTable && isSouvenirOnlyCheckout) {
        saved = await api.createOrder({
          status: 'paid',
          items: merged,
          subtotal,
          discount: payDiscount,
          promotionApplied: payApplied,
          isMember,
          total: payTotal,
          paymentMethod,
          cashReceived: paymentMethod === 'cash' ? parseFloat(cashReceived.replace(/,/g, '')) || 0 : null,
          orderChannel: checkoutChannel,
          tableName: 'ของที่ระลึก · เคาน์เตอร์',
        });
      } else {
        alert('สถานะโต๊ะ/บิลไม่ตรง — เลือกโต๊ะใหม่หรือรีเฟรช');
        return;
      }

      if (saved) {
        const paidItems = Array.isArray(saved.items) ? (saved.items as OrderItem[]) : [];
        openReceiptPrint(
          {
            id: saved.id,
            tableName: saved.tableName ?? selectedTable?.name ?? 'ของที่ระลึก · เคาน์เตอร์',
            createdAt: saved.createdAt,
            items: paidItems.map((i) => ({
              name: i.name,
              quantity: i.quantity,
              unitPrice: i.unitPrice,
              totalPrice: i.totalPrice,
            })),
            subtotal: saved.subtotal,
            discount: saved.discount,
            total: saved.total,
            paymentMethod: saved.paymentMethod,
            orderChannel: saved.orderChannel === 'delivery' ? 'delivery' : 'dine_in',
          },
          'abbrev'
        );
      }
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
      return;
    }

    setCart([]);
    setOpenOrder(null);
    setSelectedTable(null);
    setShowPayment(false);
    setCashReceived('');
    dataPollGenRef.current += 1;
    try {
      const t = await api.getTables();
      setTables(tablesFromApiRows(t));
    } catch {
      /* polling จะซิงค์ */
    }
  };

  const openPayment = () => {
    setCashReceived(orderTotal > 0 ? String(Math.ceil(orderTotal)) : '');
    if (openOrder?.orderChannel) setCheckoutChannel(openOrder.orderChannel);
    else if (isSouvenirOnlyCheckout) setCheckoutChannel('dine_in');
    setShowPayment(true);
  };

  if (loading) return <div className="h-screen flex items-center justify-center bg-stone-50">Loading...</div>;

  if (!user) {
    return (
      <div className="h-screen flex flex-col items-center justify-center bg-stone-100 p-4">
        <div className="bg-white p-12 rounded-3xl shadow-2xl text-center max-w-md w-full border border-stone-200">
          <div className="w-20 h-20 bg-orange-500 rounded-2xl mx-auto mb-6 flex items-center justify-center shadow-lg shadow-orange-200">
            <Utensils className="text-white w-10 h-10" />
          </div>
          <h1 className="text-4xl font-bold text-stone-900 mb-2">Croco Hill</h1>
          <p className="text-stone-500 mb-6 text-lg">Internal POS System</p>

          {authError && (
            <div className="mb-6 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-left text-sm text-red-800">
              {authError}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAuthError(null);
              setAuthBusy(true);
              void api
                .login(loginUserId.trim(), loginPass)
                .then((r) => {
                  setAuthToken(r.token);
                  setUser(r.user);
                })
                .catch((err) => setAuthError(err instanceof Error ? err.message : 'เข้าสู่ระบบไม่สำเร็จ'))
                .finally(() => setAuthBusy(false));
            }}
            className="space-y-4 text-left"
          >
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-stone-400">User ID</label>
              <input
                type="text"
                autoComplete="username"
                value={loginUserId}
                onChange={(e) => setLoginUserId(e.target.value)}
                className="w-full rounded-xl border border-stone-200 px-4 py-3 font-mono"
                placeholder="เช่น admin หรือ staff01"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-stone-400">
                รหัสผ่าน (6 หลัก)
              </label>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="current-password"
                maxLength={6}
                value={loginPass}
                onChange={(e) => setLoginPass(pinDigits(e.target.value, 6))}
                className="w-full rounded-xl border border-stone-200 px-4 py-3 font-mono tracking-widest"
                placeholder="••••••"
              />
            </div>
            <p className="text-xs text-stone-400">
              บัญชีเริ่มต้น: User ID <code className="font-mono">admin</code> / PIN{' '}
              <code className="font-mono">000000</code> (ฐานข้อมูลบนเครื่อง — SQLite หรือ Postgres ตามที่รัน API)
              <br />
              รัน <code className="font-mono">npm run dev:stack</code> หรือ Docker +{' '}
              <code className="font-mono">DATABASE_URL</code> ตามเดิม
            </p>
            <button
              type="submit"
              disabled={authBusy}
              className="w-full bg-stone-900 text-white py-4 rounded-xl font-semibold hover:bg-stone-800 transition-all shadow-xl disabled:opacity-60"
            >
              {authBusy ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบ'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowRegister(true);
                setRegError(null);
              }}
              className="w-full flex items-center justify-center gap-2 border border-stone-200 bg-white text-stone-800 py-3 rounded-xl font-semibold hover:bg-stone-50 transition-colors"
            >
              <UserPlus className="h-4 w-4" />
              ลงทะเบียนบัญชีใหม่
            </button>
          </form>

          <AnimatePresence>
            {showRegister && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
                role="presentation"
                onClick={() => !regBusy && setShowRegister(false)}
              >
                <motion.div
                  initial={{ scale: 0.96, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.96, opacity: 0 }}
                  className="relative w-full max-w-md rounded-3xl border border-stone-200 bg-white p-8 shadow-2xl text-left"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="register-title"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    disabled={regBusy}
                    onClick={() => setShowRegister(false)}
                    className="absolute right-4 top-4 rounded-full p-2 text-stone-400 hover:bg-stone-100 hover:text-stone-700 disabled:opacity-50"
                    aria-label="ปิด"
                  >
                    <XCircle className="h-5 w-5" />
                  </button>
                  <h2 id="register-title" className="text-xl font-bold text-stone-900 mb-1">
                    ลงทะเบียน
                  </h2>
                  <p className="text-sm text-stone-500 mb-6">
                    เก็บข้อมูลใน database ของ POS (ไม่ส่งขึ้นคลาวด์)
                  </p>

                  {regError && (
                    <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                      {regError}
                    </div>
                  )}

                  <form
                    className="space-y-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      setRegError(null);
                      if (regPass !== regPass2) {
                        setRegError('รหัสผ่านทั้งสองช่องไม่ตรงกัน');
                        return;
                      }
                      if (regPass.length !== 6) {
                        setRegError('รหัสผ่านต้องเป็นตัวเลขครบ 6 หลัก');
                        return;
                      }
                      setRegBusy(true);
                      void api
                        .register({
                          userId: regUserId,
                          password: regPass,
                          displayName: regDisplayName,
                        })
                        .then((r) => {
                          setAuthToken(r.token);
                          setUser(r.user);
                          setShowRegister(false);
                          setRegUserId('');
                          setRegDisplayName('');
                          setRegPass('');
                          setRegPass2('');
                        })
                        .catch((err) =>
                          setRegError(err instanceof Error ? err.message : 'ลงทะเบียนไม่สำเร็จ')
                        )
                        .finally(() => setRegBusy(false));
                    }}
                  >
                    <div>
                      <label className="mb-1 block text-xs font-bold uppercase text-stone-400">
                        User ID
                      </label>
                      <input
                        type="text"
                        autoComplete="off"
                        value={regUserId}
                        onChange={(e) => setRegUserId(e.target.value)}
                        className="w-full rounded-xl border border-stone-200 px-4 py-3 font-mono"
                        placeholder="2–32 ตัว: a-z 0-9 . _ -"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold uppercase text-stone-400">
                        ชื่อที่แสดง
                      </label>
                      <input
                        type="text"
                        autoComplete="name"
                        value={regDisplayName}
                        onChange={(e) => setRegDisplayName(e.target.value)}
                        className="w-full rounded-xl border border-stone-200 px-4 py-3"
                        placeholder="ชื่อบนหน้าจอ POS"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold uppercase text-stone-400">
                        รหัสผ่าน (6 หลัก)
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        value={regPass}
                        onChange={(e) => setRegPass(pinDigits(e.target.value, 6))}
                        className="w-full rounded-xl border border-stone-200 px-4 py-3 font-mono tracking-widest"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold uppercase text-stone-400">
                        ยืนยันรหัสผ่าน
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        value={regPass2}
                        onChange={(e) => setRegPass2(pinDigits(e.target.value, 6))}
                        className="w-full rounded-xl border border-stone-200 px-4 py-3 font-mono tracking-widest"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={regBusy}
                      className="w-full bg-orange-500 text-white py-3.5 rounded-xl font-semibold hover:bg-orange-600 transition-colors disabled:opacity-60"
                    >
                      {regBusy ? 'กำลังบันทึก…' : 'สร้างบัญชีและเข้าสู่ระบบ'}
                    </button>
                  </form>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen flex bg-stone-50 overflow-hidden font-sans text-stone-900">
      <nav className="w-24 bg-white border-r border-stone-200 flex flex-col items-center py-8 gap-8">
        <div className="w-12 h-12 bg-orange-500 rounded-xl flex items-center justify-center shadow-lg shadow-orange-100 mb-4">
          <Utensils className="text-white w-6 h-6" />
        </div>

        <div className="flex flex-col gap-4 flex-1">
          <NavButton
            active={activeTab === 'tables'}
            onClick={() => setActiveTab('tables')}
            icon={<TableIcon />}
            label="Tables"
          />
          <NavButton
            active={activeTab === 'menu'}
            onClick={() => setActiveTab('menu')}
            icon={<MenuIcon />}
            label="Menu"
          />
          <NavButton
            active={activeTab === 'history'}
            onClick={() => setActiveTab('history')}
            icon={<History />}
            label="Orders"
          />
          <NavButton
            active={activeTab === 'inventory'}
            onClick={() => setActiveTab('inventory')}
            icon={<Package />}
            label="Stock"
          />
        </div>

        <button
          type="button"
          onClick={() => {
            setAuthToken(null);
            setUser(null);
          }}
          className="p-3 text-stone-400 hover:text-red-500 transition-colors"
        >
          <LogOut size={24} />
        </button>
      </nav>

      <main className="flex-1 flex flex-col overflow-hidden">
        <header className="h-20 bg-white border-b border-stone-200 px-8 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-2xl font-bold">
              {activeTab === 'tables' && 'Tables'}
              {activeTab === 'menu' && 'Menu'}
              {activeTab === 'history' && 'Orders'}
              {activeTab === 'inventory' && 'สต็อก · Inventory'}
            </h2>
            <p className="text-sm text-stone-400">
              {new Date().toLocaleDateString('th-TH', { weekday: 'long', month: 'long', day: 'numeric' })}
            </p>
          </div>

          <div
            className={cn(
              'flex shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-xs font-bold',
              isOnline ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-100 text-amber-900'
            )}
            title="เชื่อมต่อ API ได้หรือไม่ — ข้อมูลโหลดใหม่ทุก ~3 วินาที"
          >
            {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {isOnline ? 'เชื่อม API' : 'ต่อ API ไม่ได้ — ตรวจ Docker / พอร์ต'}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 md:gap-4">
            {activeTab === 'inventory' && (
              <span className="hidden text-sm text-stone-500 lg:inline">
                รายการต่ำกว่าจุดสั่ง:{' '}
                <strong className="text-amber-800">{inventory.filter((x) => x.lowStock).length}</strong>
              </span>
            )}
            {activeTab === 'menu' && (
              <>
                <button
                  type="button"
                  onClick={() => setMenuEditMode((v) => !v)}
                  className={cn(
                    'shrink-0 rounded-full px-4 py-2 text-sm font-bold transition-all',
                    menuEditMode
                      ? 'bg-stone-900 text-white shadow-md'
                      : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                  )}
                >
                  แก้ไขเมนู
                </button>
                {menuEditMode && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuEditModalMode('create');
                      setMenuEditTarget(null);
                      setMenuEditModalOpen(true);
                    }}
                    className="shrink-0 rounded-full bg-orange-500 px-4 py-2 text-sm font-bold text-white shadow-md shadow-orange-100 hover:bg-orange-600"
                  >
                    เพิ่มเมนู
                  </button>
                )}
              </>
            )}
            <div className="relative hidden md:block">
              <input
                type="text"
                placeholder={
                  activeTab === 'inventory' ? 'ค้นหาสต็อก / SKU…' : 'ค้นหาเมนู…'
                }
                className="bg-stone-100 border-none rounded-full px-6 py-2 w-64 focus:ring-2 focus:ring-orange-500 transition-all"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <div className="flex items-center gap-3 bg-stone-100 rounded-full px-4 py-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-orange-200 text-xs font-bold text-orange-900">
                {user.displayName.slice(0, 1).toUpperCase()}
              </div>
              <span className="font-medium text-sm truncate max-w-[120px]">{user.displayName}</span>
            </div>
          </div>
        </header>

        <div className="flex-1 overflow-auto p-8">
          {activeTab === 'tables' && (
            <div className="flex flex-col gap-6">
              {tableView === 'floor' ? (
                <FloorPlan
                  tables={floorTables}
                  floorZones={floorZones.map((z) => ({
                    id: z.id,
                    label: z.label,
                    x: z.x,
                    y: z.y,
                    width: z.width,
                    height: z.height,
                  }))}
                  floorBlocks={floorBlocks.map((b) => ({
                    id: b.id,
                    label: b.label,
                    kind: b.kind,
                    x: b.x,
                    y: b.y,
                    width: b.width,
                    height: b.height,
                  }))}
                  selectedId={selectedTable?.id ?? null}
                  activeFloor={activeFloor}
                  onFloorChange={setActiveFloor}
                  editLayout={editLayout}
                  editTool={floorEditTool}
                  onEditToolChange={setFloorEditTool}
                  onStartFloorLayout={(tool) => {
                    setTableView('floor');
                    setEditLayout(true);
                    setFloorEditTool(tool);
                  }}
                  onEndFloorLayout={() => setEditLayout(false)}
                  onTableLayoutCommit={handleTableLayoutCommit}
                  onClearTableSelection={() => setSelectedTable(null)}
                  onZoneCreate={handleFloorZoneCreate}
                  onZoneUpdate={handleFloorZoneUpdate}
                  onZoneDelete={handleFloorZoneDelete}
                  onBlockCreate={handleFloorBlockCreate}
                  onBlockUpdate={handleFloorBlockUpdate}
                  onBlockDelete={handleFloorBlockDelete}
                  onSelect={(t) => {
                    const full = tables.find((x) => x.id === t.id);
                    if (full) setSelectedTable(full);
                  }}
                  tableView={tableView}
                  onTableViewChange={setTableView}
                />
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-stone-200 bg-white p-3 shadow-sm">
                    <span className="text-sm font-bold text-stone-900">มุมมอง</span>
                    <button
                      type="button"
                      onClick={() => setTableView('floor')}
                      className={cn(
                        'flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition-all',
                        tableView === 'floor' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                      )}
                    >
                      <LayoutGrid className="h-4 w-4 shrink-0" />
                      ผังโต๊ะ
                    </button>
                    <button
                      type="button"
                      onClick={() => setTableView('list')}
                      className={cn(
                        'flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition-all',
                        tableView === 'list' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                      )}
                    >
                      <List className="h-4 w-4 shrink-0" />
                      รายการ
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTableFormMode('create');
                        setTableFormTarget(null);
                        setTableFormOpen(true);
                      }}
                      className="ml-auto flex items-center gap-2 rounded-full bg-orange-500 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-orange-600"
                    >
                      <Plus className="h-4 w-4 shrink-0" />
                      เพิ่มโต๊ะ
                    </button>
                  </div>
                  {editLayout && (
                    <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-950">
                      คุณอยู่มุมมอง <strong>รายการ</strong> — กด <strong>ผังโต๊ะ</strong> เพื่อเห็นแผนที่และกรอบโซน
                    </p>
                  )}
                <div className="grid grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-6">
                  {tables.map((table) => (
                    <TableCard
                      key={table.id}
                      table={table}
                      isSelected={selectedTable?.id === table.id}
                      listAdmin
                      onEdit={() => {
                        setTableFormMode('edit');
                        setTableFormTarget(table);
                        setTableFormOpen(true);
                      }}
                      onDelete={() => void handleDeleteTable(table)}
                      onClick={() => setSelectedTable(table)}
                    />
                  ))}
                </div>
                </>
              )}
            </div>
          )}

          {activeTab === 'menu' && (
            <div className="flex flex-col gap-8">
              <div className="flex flex-wrap gap-2 gap-y-2 pb-2">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={cn(
                      'px-5 py-2 rounded-full text-sm font-medium transition-all sm:px-6 sm:text-base',
                      selectedCategory === cat
                        ? 'bg-orange-500 text-white shadow-lg shadow-orange-100'
                        : 'bg-white text-stone-500 hover:bg-stone-100'
                    )}
                  >
                    {CATEGORY_TAB_LABEL[cat]}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-6">
                {menu
                  .filter(
                    (item) =>
                      (selectedCategory === 'All' || item.category === selectedCategory) &&
                      item.name.toLowerCase().includes(searchQuery.toLowerCase())
                  )
                  .map((item) => (
                    <MenuItemCard
                      key={item.id}
                      item={item}
                      menuImageEpoch={menuImageEpoch}
                      editMode={menuEditMode}
                      onEdit={() => {
                        setMenuEditModalMode('edit');
                        setMenuEditTarget(item);
                        setMenuEditModalOpen(true);
                      }}
                      onAdd={() => requestAddMenuItem(item)}
                    />
                  ))}
              </div>
            </div>
          )}

          {activeTab === 'inventory' && (
            <InventoryPanel
              items={inventory}
              menuItems={menu.map((m) => ({ id: m.id, name: m.name }))}
              searchQuery={searchQuery}
              onRefresh={async () => {
                dataPollGenRef.current += 1;
                const inv = await api.getInventory();
                setInventory(inv);
              }}
            />
          )}

          {activeTab === 'history' && (
            <div className="mx-auto max-w-4xl space-y-4">
              <div className="flex flex-wrap gap-2 rounded-2xl border border-stone-200 bg-white p-2 shadow-sm">
                <button
                  type="button"
                  onClick={() => setHistorySubTab('orders')}
                  className={cn(
                    'flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-all sm:flex-none',
                    historySubTab === 'orders'
                      ? 'bg-stone-900 text-white'
                      : 'text-stone-600 hover:bg-stone-100'
                  )}
                >
                  <History className="h-4 w-4" />
                  รายการออเดอร์
                </button>
                <button
                  type="button"
                  onClick={() => setHistorySubTab('reports')}
                  className={cn(
                    'flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-all sm:flex-none',
                    historySubTab === 'reports'
                      ? 'bg-stone-900 text-white'
                      : 'text-stone-600 hover:bg-stone-100'
                  )}
                >
                  <BarChart3 className="h-4 w-4" />
                  รายงานวิเคราะห์
                </button>
              </div>

              {historySubTab === 'reports' ? (
                <ReportsPanel />
              ) : (
                <>
                  <p className="text-sm text-stone-500">ออเดอร์ล่าสุด (สูงสุด 40 รายการ)</p>
                  {ordersHistory.length === 0 ? (
                    <p className="rounded-3xl bg-white p-12 text-center text-stone-400 shadow-sm">ยังไม่มีข้อมูล</p>
                  ) : (
                    <ul className="space-y-3">
                      {ordersHistory.map((o) => (
                        <li
                          key={o.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-100 bg-white p-4 shadow-sm"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="font-bold text-stone-900">
                              {o.tableName ?? o.tableId ?? '—'} · {formatCurrency(o.total)}
                            </p>
                            <p className="text-xs text-stone-400">
                              {o.createdAt
                                ? new Date(o.createdAt).toLocaleString('th-TH', {
                                    dateStyle: 'short',
                                    timeStyle: 'short',
                                  })
                                : ''}
                              {o.createdAt ? ' · ' : ''}
                              {o.orderChannel === 'delivery' ? 'เดลิเวอรี' : 'หน้าร้าน'}
                              {' · '}
                              {o.paymentMethod === 'promptpay'
                                ? 'PromptPay'
                                : o.paymentMethod === 'cash'
                                  ? 'เงินสด'
                                  : ''}{' '}
                              · ส่วนลด {formatCurrency(o.discount ?? 0)}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {o.status === 'paid' && (
                              <>
                                <button
                                  type="button"
                                  title="ใบกำกับภาษีอย่างย่อ"
                                  onClick={() =>
                                    openReceiptPrint(
                                      {
                                        id: o.id,
                                        tableName: o.tableName,
                                        createdAt: o.createdAt,
                                        items: o.items.map((i) => ({
                                          name: i.name,
                                          quantity: i.quantity,
                                          unitPrice: i.unitPrice,
                                          totalPrice: i.totalPrice,
                                        })),
                                        subtotal: o.subtotal,
                                        discount: o.discount,
                                        total: o.total,
                                        paymentMethod: o.paymentMethod,
                                        orderChannel: o.orderChannel,
                                      },
                                      'abbrev'
                                    )
                                  }
                                  className="rounded-lg border border-stone-200 p-2 text-stone-600 hover:bg-stone-100"
                                >
                                  <Printer className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  title="ใบกำกับภาษีเต็มรูปแบบ"
                                  onClick={() =>
                                    openReceiptPrint(
                                      {
                                        id: o.id,
                                        tableName: o.tableName,
                                        createdAt: o.createdAt,
                                        items: o.items.map((i) => ({
                                          name: i.name,
                                          quantity: i.quantity,
                                          unitPrice: i.unitPrice,
                                          totalPrice: i.totalPrice,
                                        })),
                                        subtotal: o.subtotal,
                                        discount: o.discount,
                                        total: o.total,
                                        paymentMethod: o.paymentMethod,
                                        orderChannel: o.orderChannel,
                                      },
                                      'full'
                                    )
                                  }
                                  className="rounded-lg border border-stone-200 p-2 text-stone-600 hover:bg-stone-100"
                                >
                                  <span className="px-1 text-xs font-bold">เต็ม</span>
                                </button>
                              </>
                            )}
                            <span
                              className={cn(
                                'rounded-full px-3 py-1 text-xs font-bold',
                                o.status === 'paid' && 'bg-emerald-100 text-emerald-800',
                                o.status === 'pending' && 'bg-amber-100 text-amber-800',
                                o.status === 'cancelled' && 'bg-stone-200 text-stone-600'
                              )}
                            >
                              {o.status === 'pending'
                                ? 'รอกิน / ครัว'
                                : o.status === 'paid'
                                  ? 'ชำระแล้ว'
                                  : o.status}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </main>

      <aside className="w-96 bg-white border-l border-stone-200 flex flex-col">
        <div className="p-6 border-b border-stone-200 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xl font-bold">ออเดอร์ปัจจุบัน</h3>
            {selectedTable && (
              <span className="bg-orange-100 text-orange-600 px-3 py-1 rounded-full text-xs font-bold">
                โต๊ะ {selectedTable.name}
              </span>
            )}
          </div>
          {!selectedTable && !isSouvenirOnlyCheckout && (
            <p className="text-sm text-stone-400">เลือกโต๊ะจากผังหรือรายการ</p>
          )}
          {!selectedTable && isSouvenirOnlyCheckout && (
            <p className="text-sm font-semibold text-orange-700">
              Souvenir · ชำระได้โดยไม่เลือกโต๊ะ
            </p>
          )}

          <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-stone-100 bg-stone-50 p-3">
            <UserCircle className="h-5 w-5 text-orange-500" />
            <div className="flex-1">
              <p className="text-sm font-bold">ลูกค้าเป็นสมาชิก</p>
              <p className="text-[10px] text-stone-500">ใช้โปรสมาชิก (ถ้าเปิดในระบบส่วนลด)</p>
            </div>
            <input
              type="checkbox"
              className="h-5 w-5 accent-orange-500"
              checked={isMember}
              onChange={(e) => setIsMember(e.target.checked)}
            />
          </label>

          {promoApplied.length > 0 && combinedLineItems.length > 0 && (
            <div className="flex flex-col gap-1 rounded-2xl bg-amber-50/80 p-3 text-xs">
              <span className="flex items-center gap-1 font-bold text-amber-900">
                <Tag className="h-3.5 w-3.5" />
                ส่วนลดที่ใช้ได้
              </span>
              {promoApplied.map((p) => (
                <span key={p.id} className="text-amber-800">
                  {p.name}: −{formatCurrency(p.amount)}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-auto p-6 flex flex-col gap-4">
          {openOrder && openOrder.items.length > 0 && (
            <div className="space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3">
              <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-emerald-800">
                <ChefHat className="h-4 w-4 shrink-0" />
                ส่งครัวแล้ว (รอกิน / สั่งเพิ่มได้)
              </p>
              <ul className="space-y-2">
                {openOrder.items.map((item) => (
                  <li
                    key={item.lineId}
                    className="flex justify-between gap-2 rounded-xl bg-white/90 px-3 py-2 text-sm"
                  >
                    <span className="min-w-0 font-medium text-stone-800">
                      {item.name}
                      <span className="text-stone-400"> ×{item.quantity}</span>
                    </span>
                    <span className="shrink-0 font-bold text-stone-700">
                      {formatCurrency(item.totalPrice)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {cart.length === 0 && (!openOrder || openOrder.items.length === 0) ? (
            <div className="flex-1 flex flex-col items-center justify-center text-stone-300 gap-4">
              <Utensils size={48} strokeWidth={1} />
              <p>ยังไม่มีรายการ</p>
              <p className="text-center text-xs text-stone-400 px-4">
                เลือกเมนูแล้วกด <strong className="text-stone-600">ส่งครัว</strong> ก่อนชำระ หรือชำระทันทีถ้าไม่ส่งครัว
              </p>
            </div>
          ) : null}

          {cart.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wide text-stone-500">ยังไม่ส่งครัว</p>
              {cart.map((item) => (
                <div key={item.lineId} className="flex items-center gap-4 bg-stone-50 p-3 rounded-2xl">
                  <div className="flex-1 min-w-0">
                    <h4 className="font-bold text-sm">{item.name}</h4>
                    {Object.keys(item.selectedOptions).length > 0 && (
                      <p className="text-[10px] text-stone-500 truncate">
                        {Object.entries(item.selectedOptions)
                          .map(([k, v]) => `${k}: ${v}`)
                          .join(' · ')}
                      </p>
                    )}
                    <p className="text-xs text-stone-400">
                      {formatCurrency(item.unitPrice)} × {item.quantity}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 bg-white rounded-xl p-1 shadow-sm">
                    <button
                      type="button"
                      onClick={() => updateQuantity(item.lineId, -1)}
                      className="p-1 hover:bg-stone-100 rounded-lg transition-colors"
                    >
                      <Minus size={14} />
                    </button>
                    <span className="font-bold text-sm w-4 text-center">{item.quantity}</span>
                    <button
                      type="button"
                      onClick={() => updateQuantity(item.lineId, 1)}
                      className="p-1 hover:bg-stone-100 rounded-lg transition-colors"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                  <div className="text-right min-w-[72px]">
                    <p className="font-bold text-sm">{formatCurrency(item.totalPrice)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-6 bg-stone-50 border-t border-stone-200 rounded-t-3xl">
          <div className="flex flex-col gap-2 mb-6">
            <div className="flex justify-between text-stone-500">
              <span>ยอดก่อนส่วนลด</span>
              <span>{formatCurrency(cartSubtotal)}</span>
            </div>
            <div className="flex justify-between text-stone-500">
              <span>ส่วนลด</span>
              <span className="text-emerald-600">−{formatCurrency(promoDiscount)}</span>
            </div>
            <div className="flex justify-between text-xl font-bold mt-2 pt-2 border-t border-stone-200">
              <span>ยอดชำระ</span>
              <span className="text-orange-600">{formatCurrency(orderTotal)}</span>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled={!selectedTable || cart.length === 0}
              onClick={() => void handleSendToKitchen()}
              className="flex w-full items-center justify-center gap-2 border-2 border-orange-500 bg-orange-50 py-3.5 rounded-2xl font-bold text-orange-800 transition-all hover:bg-orange-100 disabled:cursor-not-allowed disabled:opacity-45 disabled:border-stone-200 disabled:bg-stone-100 disabled:text-stone-400"
            >
              <ChefHat className="h-5 w-5 shrink-0" />
              ส่งครัว
            </button>
            <button
              type="button"
              disabled={combinedLineItems.length === 0 || (!selectedTable && !isSouvenirOnlyCheckout)}
              onClick={openPayment}
              className="w-full bg-stone-900 text-white py-4 rounded-2xl font-bold hover:bg-stone-800 transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-xl shadow-stone-200"
            >
              ชำระเงิน
            </button>
          </div>
        </div>
      </aside>

      <AnimatePresence>
        {showPayment && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white rounded-[40px] w-full max-w-lg max-h-[min(92vh,900px)] overflow-y-auto shadow-2xl"
            >
              <div className="p-8 border-b border-stone-100 flex justify-between items-center">
                <h3 className="text-2xl font-bold">ชำระเงิน</h3>
                <button type="button" onClick={() => setShowPayment(false)} className="text-stone-400 hover:text-stone-600">
                  <XCircle size={24} />
                </button>
              </div>

              <div className="p-8 flex flex-col gap-6">
                <div className="text-center">
                  <p className="text-stone-400 mb-1">ยอดชำระ</p>
                  <h4 className="text-5xl font-black text-stone-900">{formatCurrency(orderTotal)}</h4>
                  {promoDiscount > 0 && (
                    <p className="mt-2 text-xs text-emerald-600">หักส่วนลดแล้ว {formatCurrency(promoDiscount)}</p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <PaymentMethodButton
                    active={paymentMethod === 'cash'}
                    onClick={() => setPaymentMethod('cash')}
                    icon={<Banknote />}
                    label="เงินสด"
                  />
                  <PaymentMethodButton
                    active={paymentMethod === 'promptpay'}
                    onClick={() => setPaymentMethod('promptpay')}
                    icon={<CreditCard />}
                    label="PromptPay"
                  />
                </div>

                <div>
                  <p className="mb-2 text-center text-xs font-bold uppercase text-stone-400">ช่องทางขาย</p>
                  <div className="grid grid-cols-2 gap-4">
                    <PaymentMethodButton
                      active={checkoutChannel === 'dine_in'}
                      onClick={() => setCheckoutChannel('dine_in')}
                      icon={<Store />}
                      label="หน้าร้าน"
                    />
                    <PaymentMethodButton
                      active={checkoutChannel === 'delivery'}
                      onClick={() => setCheckoutChannel('delivery')}
                      icon={<Truck />}
                      label="เดลิเวอรี"
                    />
                  </div>
                </div>

                {paymentMethod === 'cash' && (
                  <div className="space-y-3 rounded-[24px] border border-stone-200 bg-stone-50 p-6">
                    <label className="block text-xs font-bold uppercase text-stone-400">รับเงินมา (บาท)</label>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      className="w-full rounded-2xl border border-stone-200 px-4 py-3 text-lg font-bold"
                      value={cashReceived}
                      onChange={(e) => setCashReceived(e.target.value)}
                    />
                    <p className="text-sm text-stone-600">
                      เงินทอน:{' '}
                      <span className="font-black text-orange-600">
                        {formatCurrency(
                          Math.max(0, (parseFloat(cashReceived.replace(/,/g, '')) || 0) - orderTotal)
                        )}
                      </span>
                    </p>
                  </div>
                )}

                {paymentMethod === 'promptpay' && (
                  <div className="flex flex-col gap-4">
                    <div className="flex flex-col items-center gap-4 bg-stone-50 p-6 rounded-[32px] border-2 border-dashed border-stone-200">
                      <p className="text-xs font-bold text-stone-500">QR ให้ลูกค้าสแกนจ่าย (ร้านรับเงิน)</p>
                      <div className="bg-white p-4 rounded-2xl shadow-sm">
                        <QRCodeSVG value={`promptpay://0812345678/${orderTotal.toFixed(2)}`} size={180} />
                      </div>
                      <p className="text-xs text-stone-400 font-medium text-center">
                        สแกนด้วยแอปธนาคาร · ยอด {formatCurrency(orderTotal)}
                      </p>
                    </div>
                    <QrScanPromptPay
                      onDecoded={(text) => {
                        console.info('PromptPay / QR:', text);
                      }}
                    />
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void handleCheckout()}
                  className="w-full bg-orange-500 text-white py-5 rounded-2xl font-bold text-lg hover:bg-orange-600 transition-all shadow-xl shadow-orange-100"
                >
                  ยืนยันรับเงิน · เปิดใบกำกับย่อ
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {optionsItem && (
        <MenuOptionsModal
          item={optionsItem}
          onClose={() => setOptionsItem(null)}
          onConfirm={(sel) => {
            addLineToCart(optionsItem, sel);
            setOptionsItem(null);
          }}
        />
      )}

      <MenuEditModal
        open={menuEditModalOpen}
        mode={menuEditModalMode}
        item={menuEditTarget}
        stockItems={stockForMenuEdit}
        busy={menuFormBusy}
        onClose={() => {
          if (menuFormBusy) return;
          setMenuEditModalOpen(false);
          setMenuEditTarget(null);
        }}
        onSubmit={handleMenuFormSubmit}
      />

      <TableFormModal
        open={tableFormOpen}
        mode={tableFormMode}
        table={tableFormTarget}
        busy={tableFormBusy}
        onClose={() => {
          if (tableFormBusy) return;
          setTableFormOpen(false);
          setTableFormTarget(null);
        }}
        onSubmit={handleTableFormSubmit}
      />
    </div>
  );
}

function NavButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex flex-col items-center gap-1 p-3 rounded-2xl transition-all group',
        active ? 'bg-stone-900 text-white shadow-lg' : 'text-stone-400 hover:bg-stone-100'
      )}
    >
      {React.cloneElement(icon as React.ReactElement, { size: 24 })}
      <span className="text-[10px] font-bold uppercase tracking-wider">{label}</span>
    </button>
  );
}

const TableCard: React.FC<{
  table: Table;
  isSelected: boolean;
  onClick: () => void;
  listAdmin?: boolean;
  onEdit?: () => void;
  onDelete?: () => void;
}> = ({ table, isSelected, onClick, listAdmin, onEdit, onDelete }) => {
  const statusColors = {
    available: 'bg-emerald-500',
    occupied: 'bg-orange-500',
    reserved: 'bg-blue-500',
  };

  return (
    <div
      className={cn(
        'relative rounded-[32px] border-2 transition-all group',
        isSelected ? 'border-stone-900 bg-white shadow-xl -translate-y-1' : 'border-transparent bg-white shadow-sm hover:shadow-md'
      )}
    >
      {listAdmin && (
        <div
          className="absolute right-3 top-3 z-10 flex gap-1 opacity-100 sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onEdit?.();
            }}
            className="rounded-xl bg-white/95 p-2 shadow-md ring-1 ring-stone-200 hover:bg-stone-100"
            aria-label="แก้ไขโต๊ะ"
          >
            <Pencil size={16} />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete?.();
            }}
            disabled={table.status === 'occupied' || !!table.currentOrderId}
            className="rounded-xl bg-white/95 p-2 shadow-md ring-1 ring-stone-200 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40"
            aria-label="ลบโต๊ะ"
          >
            <Trash2 size={16} />
          </button>
        </div>
      )}
      <button
        type="button"
        onClick={onClick}
        className="flex w-full flex-col gap-4 rounded-[32px] p-6 text-left"
      >
        <div className="flex justify-between items-start">
          <div className={cn('w-3 h-3 rounded-full', statusColors[table.status])} />
          <span className="text-xs font-bold text-stone-400">{table.capacity} ที่นั่ง</span>
        </div>
        <div>
          <h4 className="text-2xl font-black">{table.name}</h4>
          <p className="text-xs font-medium text-stone-400 uppercase tracking-widest mt-1">{table.status}</p>
          {table.zone && (
            <p className="text-[10px] text-stone-400 mt-1">
              {ZONE_DISPLAY[table.zone] ?? table.zone}
            </p>
          )}
          <p className="text-[10px] text-stone-400 mt-0.5">ชั้น {table.floor ?? 2}</p>
        </div>
        {table.status === 'occupied' && (
          <div className="mt-auto flex items-center justify-between border-t border-stone-100 pt-4">
            <span className="text-[10px] font-bold text-orange-500">มีออเดอร์</span>
          </div>
        )}
      </button>
    </div>
  );
};

const MenuItemCard: React.FC<{
  item: MenuItem;
  onAdd: () => void;
  editMode?: boolean;
  onEdit?: () => void;
  menuImageEpoch?: number;
}> = ({ item, onAdd, editMode, onEdit, menuImageEpoch = 0 }) => {
  const custom = api.menuImageSrc(item.imageUrl, menuImageEpoch);
  const imgSrc =
    custom ||
    `https://picsum.photos/seed/${encodeURIComponent(item.name)}/400/400`;
  return (
    <div className="bg-white p-4 rounded-[32px] shadow-sm hover:shadow-xl transition-all group border border-transparent hover:border-stone-100">
      <div className="aspect-square bg-stone-100 rounded-[24px] mb-4 overflow-hidden relative">
        <img
          key={`${item.id}-${item.imageUrl ?? 'none'}-${item.name}-${menuImageEpoch}`}
          src={imgSrc}
          alt={item.name}
          className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500"
          referrerPolicy="no-referrer"
        />
        <div className="absolute top-3 left-3 bg-white/90 backdrop-blur px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider">
          {item.category}
        </div>
        {editMode && onEdit && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onEdit();
            }}
            className="absolute top-3 right-3 flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-stone-800 shadow-md backdrop-blur hover:bg-orange-500 hover:text-white"
            aria-label="แก้ไขเมนู"
          >
            <Pencil size={16} />
          </button>
        )}
        {item.options && item.options.length > 0 && (
          <div
            className={cn(
              'absolute bottom-3 rounded-full bg-orange-500 px-2 py-0.5 text-[9px] font-bold text-white',
              editMode && onEdit ? 'right-14' : 'right-3'
            )}
          >
            เลือก option
          </div>
        )}
      </div>
      <h4 className="font-bold text-stone-900 mb-1 line-clamp-1">{item.name}</h4>
      <div className="flex items-center justify-between mt-2">
        <span className="font-black text-orange-600">{formatCurrency(item.price)}</span>
        <button
          type="button"
          onClick={onAdd}
          className="w-10 h-10 bg-stone-900 text-white rounded-2xl flex items-center justify-center hover:bg-orange-500 transition-all shadow-lg shadow-stone-100"
        >
          <Plus size={20} />
        </button>
      </div>
    </div>
  );
};

function PaymentMethodButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex flex-col items-center gap-3 p-6 rounded-[32px] border-2 transition-all',
        active ? 'border-stone-900 bg-stone-900 text-white shadow-xl' : 'border-stone-100 bg-white text-stone-400 hover:border-stone-200'
      )}
    >
      {React.cloneElement(icon as React.ReactElement, { size: 32 })}
      <span className="font-bold">{label}</span>
    </button>
  );
}
