import React, { useEffect, useState } from 'react';
import { X, Pencil, Trash2, ArrowUpDown, History, Link2 } from 'lucide-react';
import { motion } from 'motion/react';
import type { InventoryItem, InventoryMovement } from '../api/client';
import * as api from '../api/client';
import { cn, formatCurrency } from '../lib/utils';

const UNITS = ['pcs', 'kg', 'g', 'L', 'ml', 'pack', 'box'] as const;

const REASON_LABEL: Record<string, string> = {
  adjustment: 'ปรับยอด',
  receive: 'รับเข้า',
  sale: 'ขาย / ใช้ในร้าน',
  waste: 'สูญเสีย / ทิ้ง',
  count: 'นับสต็อก',
};

export type InventoryFormPayload = {
  name: string;
  unit: string;
  sku: string | null;
  quantity: number;
  reorderLevel: number;
  costPerUnit: number | null;
  menuItemId: string | null;
  /** หักสต็อกกี่หน่วย ต่อ 1 หน่วยเมนูที่เชื่อม (ขาย 1 จาน → หักเท่านี้) */
  deductPerUnit: number;
  notes: string;
};

function ItemModal({
  open,
  mode,
  item,
  menuItems,
  onClose,
  onSubmit,
  busy,
}: {
  open: boolean;
  mode: 'create' | 'edit';
  item: InventoryItem | null;
  menuItems: { id: string; name: string }[];
  onClose: () => void;
  onSubmit: (id: string | null, payload: InventoryFormPayload) => Promise<void>;
  busy: boolean;
}) {
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [unit, setUnit] = useState<string>('pcs');
  const [quantity, setQuantity] = useState('0');
  const [reorderLevel, setReorderLevel] = useState('5');
  const [cost, setCost] = useState('');
  const [menuItemId, setMenuItemId] = useState('');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErr(null);
    if (mode === 'edit' && item) {
      setName(item.name);
      setSku(item.sku ?? '');
      setUnit(UNITS.includes(item.unit as (typeof UNITS)[number]) ? item.unit : 'pcs');
      setQuantity(String(item.quantity));
      setReorderLevel(String(item.reorderLevel));
      setCost(item.costPerUnit != null ? String(item.costPerUnit) : '');
      setMenuItemId(item.menuItemId ?? '');
      setDeductPerUnit(String(item.deductPerUnit ?? 1));
      setNotes(item.notes ?? '');
    } else {
      setName('');
      setSku('');
      setUnit('pcs');
      setQuantity('0');
      setReorderLevel('5');
      setCost('');
      setMenuItemId('');
      setDeductPerUnit('1');
      setNotes('');
    }
  }, [open, mode, item]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const n = name.trim();
    if (!n) {
      setErr('กรอกชื่อสินค้า');
      return;
    }
    const q = Number(quantity);
    const rl = Number(reorderLevel);
    if (mode === 'create' && (Number.isNaN(q) || q < 0)) {
      setErr('จำนวนเริ่มต้นไม่ถูกต้อง');
      return;
    }
    if (Number.isNaN(rl) || rl < 0) {
      setErr('จุดสั่งซื้อไม่ถูกต้อง');
      return;
    }
    let costPerUnit: number | null = null;
    if (cost.trim()) {
      const c = Number(cost);
      if (Number.isNaN(c) || c < 0) {
        setErr('ต้นทุนต่อหน่วยไม่ถูกต้อง');
        return;
      }
      costPerUnit = c;
    }
    const dpu = Number(deductPerUnit);
    if (Number.isNaN(dpu) || dpu <= 0) {
      setErr('หักต่อหน่วยเมนูต้องมากกว่า 0');
      return;
    }
    const payload: InventoryFormPayload = {
      name: n,
      unit,
      sku: sku.trim() || null,
      quantity: mode === 'create' ? q : item!.quantity,
      reorderLevel: rl,
      costPerUnit,
      menuItemId: menuItemId || null,
      deductPerUnit: dpu,
      notes: notes.trim().slice(0, 500),
    };
    try {
      await onSubmit(mode === 'edit' ? item!.id : null, payload);
      onClose();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : String(ex));
    }
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4" role="dialog">
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-bold text-stone-900">
            {mode === 'create' ? 'เพิ่มรายการสต็อก' : 'แก้ไขรายการ'}
          </h3>
          <button type="button" onClick={onClose} className="rounded-full p-2 text-stone-400 hover:bg-stone-100">
            <X className="h-5 w-5" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <label className="block text-sm font-semibold text-stone-700">
            ชื่อสินค้า / วัตถุดิบ
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2"
              maxLength={200}
            />
          </label>
          <label className="block text-sm font-semibold text-stone-700">
            SKU (ถ้ามี)
            <input
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2"
              maxLength={80}
            />
          </label>
          <label className="block text-sm font-semibold text-stone-700">
            หน่วย
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2"
            >
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </label>
          {mode === 'create' && (
            <label className="block text-sm font-semibold text-stone-700">
              จำนวนเริ่มต้น
              <input
                type="number"
                step="any"
                min={0}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2"
              />
            </label>
          )}
          <label className="block text-sm font-semibold text-stone-700">
            จุดเตือนสั่งซื้อ (ต่ำกว่าหรือเท่ากับนี้ = เตือน)
            <input
              type="number"
              step="any"
              min={0}
              value={reorderLevel}
              onChange={(e) => setReorderLevel(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2"
            />
          </label>
          <label className="block text-sm font-semibold text-stone-700">
            ต้นทุนต่อหน่วย (บาท · ไม่บังคับ)
            <input
              type="number"
              step="any"
              min={0}
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2"
              placeholder="เว้นว่างได้"
            />
          </label>
          <label className="block text-sm font-semibold text-stone-700">
            เชื่อมเมนูแบบเดิม (1 วัตถุดิบ / หักตามช่องด้านล่าง)
            <select
              value={menuItemId}
              onChange={(e) => setMenuItemId(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2"
            >
              <option value="">— ไม่ใช้แบบนี้ —</option>
              {menuItems.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs font-normal text-stone-500">
              ถ้ามีสูตรในแก้ไขเมนูแล้ว ระบบจะใช้สูตรนั้นก่อน — แถวนี้ใช้เมื่อยังไม่มีสูตร
            </span>
          </label>
          <label className="block text-sm font-semibold text-stone-700">
            หักสต็อกต่อ 1 หน่วยเมนู
            <input
              type="number"
              step="any"
              min={0.0001}
              value={deductPerUnit}
              onChange={(e) => setDeductPerUnit(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2"
            />
            <span className="mt-1 block text-xs font-normal text-stone-500">
              เมื่อขายเมนูที่เชื่อม 1 ที่ ระบบจะหักสต็อก = จำนวนนี้ × จำนวนที่ขาย (ค่าเริ่มต้น 1)
            </span>
          </label>
          <label className="block text-sm font-semibold text-stone-700">
            หมายเหตุ
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2"
            />
          </label>
          {mode === 'edit' && (
            <p className="text-xs text-stone-500">
              ปรับจำนวนสต็อกใช้ปุ่ม «ปรับยอด» ในรายการ — ระบบจะบันทึกประวัติ
            </p>
          )}
          {err && <p className="text-sm font-medium text-red-600">{err}</p>}
          <div className="mt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full px-4 py-2 text-sm font-bold text-stone-600 hover:bg-stone-100"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-full bg-orange-500 px-5 py-2 text-sm font-bold text-white disabled:opacity-60"
            >
              {busy ? 'กำลังบันทึก…' : 'บันทึก'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}

function AdjustModal({
  open,
  item,
  onClose,
  onSubmit,
  busy,
}: {
  open: boolean;
  item: InventoryItem | null;
  onClose: () => void;
  onSubmit: (delta: number, reason: string, note: string) => Promise<void>;
  busy: boolean;
}) {
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('receive');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDelta('');
    setReason('receive');
    setNote('');
    setErr(null);
  }, [open, item]);

  if (!open || !item) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const d = Number(delta);
    if (Number.isNaN(d) || d === 0) {
      setErr('ระบุจำนวนที่เปลี่ยน (บวก = เข้า, ลบ = ออก)');
      return;
    }
    try {
      await onSubmit(d, reason, note.trim());
      onClose();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : String(ex));
    }
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-bold text-stone-900">ปรับยอดสต็อก</h3>
          <button type="button" onClick={onClose} className="rounded-full p-2 text-stone-400 hover:bg-stone-100">
            <X className="h-5 w-5" />
          </button>
        </div>
        <p className="mb-3 text-sm text-stone-600">
          <span className="font-bold text-stone-900">{item.name}</span>
          <span className="text-stone-400"> · คงเหลือ {item.quantity} {item.unit}</span>
        </p>
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <label className="block text-sm font-semibold text-stone-700">
            จำนวนที่เปลี่ยน (delta)
            <input
              type="number"
              step="any"
              value={delta}
              onChange={(e) => setDelta(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2"
              placeholder="เช่น +10 หรือ -2"
            />
          </label>
          <label className="block text-sm font-semibold text-stone-700">
            เหตุผล
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2"
            >
              {Object.entries(REASON_LABEL).map(([k, lab]) => (
                <option key={k} value={k}>
                  {lab}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-semibold text-stone-700">
            หมายเหตุ (ไม่บังคับ)
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2"
            />
          </label>
          {err && <p className="text-sm font-medium text-red-600">{err}</p>}
          <div className="mt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full px-4 py-2 text-sm font-bold text-stone-600 hover:bg-stone-100"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-full bg-stone-900 px-5 py-2 text-sm font-bold text-white disabled:opacity-60"
            >
              {busy ? 'กำลังบันทึก…' : 'บันทึกการปรับยอด'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}

function MovementsModal({
  open,
  item,
  movements,
  loading,
  onClose,
}: {
  open: boolean;
  item: InventoryItem | null;
  movements: InventoryMovement[];
  loading: boolean;
  onClose: () => void;
}) {
  if (!open || !item) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        className="max-h-[85vh] w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-xl flex flex-col"
      >
        <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4">
          <div>
            <h3 className="text-lg font-bold text-stone-900">ประวัติการเคลื่อนไหว</h3>
            <p className="text-sm text-stone-500">{item.name}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-full p-2 text-stone-400 hover:bg-stone-100">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          {loading ? (
            <p className="text-center text-stone-400">กำลังโหลด…</p>
          ) : movements.length === 0 ? (
            <p className="text-center text-stone-400">ยังไม่มีประวัติ</p>
          ) : (
            <ul className="space-y-2">
              {movements.map((m) => (
                <li
                  key={m.id}
                  className="rounded-xl border border-stone-100 bg-stone-50 px-3 py-2 text-sm"
                >
                  <div className="flex justify-between gap-2">
                    <span className={cn('font-bold', m.delta >= 0 ? 'text-emerald-700' : 'text-red-600')}>
                      {m.delta >= 0 ? '+' : ''}
                      {m.delta}
                    </span>
                    <span className="text-stone-500">คงเหลือ {m.quantityAfter}</span>
                  </div>
                  <div className="mt-1 text-xs text-stone-600">
                    {REASON_LABEL[m.reason] ?? m.reason}
                    {m.note ? ` · ${m.note}` : ''}
                    {m.orderId ? (
                      <span>
                        {' '}
                        · ออเดอร์ {m.orderId.slice(0, 8)}…
                        {m.orderTableName != null && m.orderTableName !== ''
                          ? ` · โต๊ะ/อ้างอิง ${m.orderTableName}`
                          : ''}
                        {m.orderTotal != null && !Number.isNaN(m.orderTotal)
                          ? ` · ยอด ${formatCurrency(m.orderTotal)}`
                          : ''}
                      </span>
                    ) : null}
                  </div>
                  <div className="text-xs text-stone-400">
                    {m.createdAt
                      ? new Date(m.createdAt).toLocaleString('th-TH', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })
                      : ''}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </motion.div>
    </div>
  );
}

function AddToMenuRecipeModal({
  open,
  inventoryItem,
  menuItems,
  onClose,
  onSaved,
}: {
  open: boolean;
  inventoryItem: InventoryItem | null;
  menuItems: { id: string; name: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [menuId, setMenuId] = useState('');
  const [qty, setQty] = useState('1');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMenuId('');
    setQty('1');
    setErr(null);
  }, [open, inventoryItem]);

  if (!open || !inventoryItem) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (!menuId) {
      setErr('เลือกเมนู');
      return;
    }
    const q = Number(qty);
    if (Number.isNaN(q) || q <= 0) {
      setErr('ปริมาณต้องมากกว่า 0');
      return;
    }
    setSaving(true);
    try {
      const existing = await api.getMenuRecipe(menuId);
      const invId = inventoryItem.id;
      const others = existing
        .filter((l) => l.inventoryItemId !== invId)
        .map((l) => ({ inventoryItemId: l.inventoryItemId, qtyPerUnit: l.qtyPerUnit }));
      await api.putMenuRecipe(menuId, {
        lines: [...others, { inventoryItemId: invId, qtyPerUnit: q }],
      });
      onSaved();
      onClose();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : String(ex));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/40 p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-bold text-stone-900">ใส่ในสูตรเมนู</h3>
          <button type="button" onClick={onClose} className="rounded-full p-2 text-stone-400 hover:bg-stone-100">
            <X className="h-5 w-5" />
          </button>
        </div>
        <p className="mb-3 text-sm text-stone-600">
          <span className="font-semibold text-stone-900">{inventoryItem.name}</span> — จำนวนที่หักต่อการขายเมนู 1 ที่
        </p>
        {menuItems.length === 0 ? (
          <p className="text-sm text-stone-500">ยังไม่มีเมนูในระบบ</p>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <label className="block text-sm font-semibold text-stone-700">
              เมนู
              <select
                value={menuId}
                onChange={(e) => setMenuId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2"
              >
                <option value="">— เลือก —</option>
                {[...menuItems]
                  .sort((a, b) => a.name.localeCompare(b.name, 'th'))
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="block text-sm font-semibold text-stone-700">
              จำนวนต่อขาย 1 ที่ (หน่วย: {inventoryItem.unit})
              <input
                type="number"
                step="any"
                min={0.0001}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 font-mono"
              />
            </label>
            {err && <p className="text-sm font-medium text-red-600">{err}</p>}
            <div className="mt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-full px-4 py-2 text-sm font-bold text-stone-600 hover:bg-stone-100"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-full bg-orange-500 px-5 py-2 text-sm font-bold text-white disabled:opacity-60"
              >
                {saving ? 'กำลังบันทึก…' : 'บันทึกในสูตร'}
              </button>
            </div>
          </form>
        )}
      </motion.div>
    </div>
  );
}

export const InventoryPanel: React.FC<{
  items: InventoryItem[];
  menuItems: { id: string; name: string }[];
  searchQuery: string;
  onRefresh: () => Promise<void>;
}> = ({ items, menuItems, searchQuery, onRefresh }) => {
  const [itemModal, setItemModal] = useState<'create' | 'edit' | null>(null);
  const [editTarget, setEditTarget] = useState<InventoryItem | null>(null);
  const [recipeStockTarget, setRecipeStockTarget] = useState<InventoryItem | null>(null);
  const [adjustTarget, setAdjustTarget] = useState<InventoryItem | null>(null);
  const [movTarget, setMovTarget] = useState<InventoryItem | null>(null);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [movLoading, setMovLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const filtered = items.filter((it) =>
    `${it.name} ${it.sku ?? ''}`.toLowerCase().includes(searchQuery.toLowerCase())
  );

  async function handleItemSubmit(id: string | null, payload: InventoryFormPayload) {
    setBusy(true);
    try {
      if (id) {
        await api.patchInventoryItem(id, {
          name: payload.name,
          unit: payload.unit,
          sku: payload.sku,
          reorderLevel: payload.reorderLevel,
          costPerUnit: payload.costPerUnit,
          menuItemId: payload.menuItemId,
          deductPerUnit: payload.deductPerUnit,
          notes: payload.notes,
        });
      } else {
        await api.createInventoryItem({
          name: payload.name,
          unit: payload.unit,
          sku: payload.sku,
          quantity: payload.quantity,
          reorderLevel: payload.reorderLevel,
          costPerUnit: payload.costPerUnit,
          menuItemId: payload.menuItemId,
          deductPerUnit: payload.deductPerUnit,
          notes: payload.notes,
        });
      }
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleAdjust(delta: number, reason: string, note: string) {
    if (!adjustTarget) return;
    setBusy(true);
    try {
      await api.adjustInventoryStock(adjustTarget.id, { delta, reason, note });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function openMovements(it: InventoryItem) {
    setMovTarget(it);
    setMovLoading(true);
    setMovements([]);
    try {
      const rows = await api.getInventoryMovements(it.id, 50);
      setMovements(rows);
    } finally {
      setMovLoading(false);
    }
  }

  return (
    <>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-stone-500">
            จัดการสต็อก — สูตรเมนูหลายวัตถุดิบตั้งที่แก้ไขเมนู หรือกดไอคอนลิงก์ในตารางเพื่อใส่รายการนี้ในสูตรเมนู
          </p>
          <button
            type="button"
            onClick={() => {
              setEditTarget(null);
              setItemModal('create');
            }}
            className="rounded-full bg-orange-500 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-orange-600"
          >
            เพิ่มรายการ
          </button>
        </div>
        <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white shadow-sm">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead className="border-b border-stone-100 bg-stone-50 text-xs font-bold uppercase tracking-wide text-stone-500">
              <tr>
                <th className="px-4 py-3">สินค้า</th>
                <th className="px-4 py-3">SKU</th>
                <th className="px-4 py-3">คงเหลือ</th>
                <th className="px-4 py-3">หัก/เมนู</th>
                <th className="px-4 py-3">จุดสั่ง</th>
                <th className="px-4 py-3">ต้นทุน/หน่วย</th>
                <th className="px-4 py-3">สถานะ</th>
                <th className="px-4 py-3 text-right">การทำงาน</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-stone-400">
                    {items.length === 0 ? 'ยังไม่มีรายการ — กด «เพิ่มรายการ»' : 'ไม่พบผลค้นหา'}
                  </td>
                </tr>
              ) : (
                filtered.map((it) => (
                  <tr key={it.id} className="border-b border-stone-50 hover:bg-stone-50/80">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-stone-900">{it.name}</div>
                      {it.menuItemId && (
                        <div className="text-xs text-stone-400">
                          เชื่อมเมนู: {menuItems.find((m) => m.id === it.menuItemId)?.name ?? it.menuItemId}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-stone-600">{it.sku ?? '—'}</td>
                    <td className="px-4 py-3 font-mono font-medium">
                      {it.quantity} <span className="text-stone-400">{it.unit}</span>
                    </td>
                    <td className="px-4 py-3 text-stone-600">
                      {it.menuItemId ? (
                        <span className="font-mono">{it.deductPerUnit ?? 1}</span>
                      ) : (
                        <span className="text-stone-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-stone-600">{it.reorderLevel}</td>
                    <td className="px-4 py-3 text-stone-600">
                      {it.costPerUnit != null ? formatCurrency(it.costPerUnit) : '—'}
                    </td>
                    <td className="px-4 py-3">
                      {it.lowStock ? (
                        <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">
                          ต่ำ · ควรสั่ง
                        </span>
                      ) : (
                        <span className="text-xs text-emerald-700">ปกติ</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap justify-end gap-1">
                        <button
                          type="button"
                          title="ปรับยอด"
                          onClick={() => setAdjustTarget(it)}
                          className="rounded-lg p-2 text-stone-600 hover:bg-stone-200"
                        >
                          <ArrowUpDown className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          title="ประวัติ"
                          onClick={() => void openMovements(it)}
                          className="rounded-lg p-2 text-stone-600 hover:bg-stone-200"
                        >
                          <History className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          title="ใส่ในสูตรเมนู"
                          onClick={() => setRecipeStockTarget(it)}
                          className="rounded-lg p-2 text-amber-700 hover:bg-amber-50"
                        >
                          <Link2 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          title="แก้ไข"
                          onClick={() => {
                            setEditTarget(it);
                            setItemModal('edit');
                          }}
                          className="rounded-lg p-2 text-stone-600 hover:bg-stone-200"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          title="ลบ"
                          onClick={async () => {
                            if (!confirm(`ลบรายการ «${it.name}» และประวัติทั้งหมด?`)) return;
                            setBusy(true);
                            try {
                              await api.deleteInventoryItem(it.id);
                              await onRefresh();
                            } catch (e) {
                              alert(e instanceof Error ? e.message : String(e));
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="rounded-lg p-2 text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ItemModal
        open={itemModal != null}
        mode={itemModal === 'edit' ? 'edit' : 'create'}
        item={editTarget}
        menuItems={menuItems}
        onClose={() => {
          setItemModal(null);
          setEditTarget(null);
        }}
        onSubmit={handleItemSubmit}
        busy={busy}
      />
      <AdjustModal
        open={adjustTarget != null}
        item={adjustTarget}
        onClose={() => setAdjustTarget(null)}
        onSubmit={handleAdjust}
        busy={busy}
      />
      <MovementsModal
        open={movTarget != null}
        item={movTarget}
        movements={movements}
        loading={movLoading}
        onClose={() => {
          setMovTarget(null);
          setMovements([]);
        }}
      />
      <AddToMenuRecipeModal
        open={recipeStockTarget != null}
        inventoryItem={recipeStockTarget}
        menuItems={menuItems}
        onClose={() => setRecipeStockTarget(null)}
        onSaved={() => void onRefresh()}
      />
    </>
  );
};
