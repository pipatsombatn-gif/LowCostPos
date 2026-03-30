import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '../lib/utils';
import { getMenuRecipe, menuImageSrc } from '../api/client';
import type { InventoryItem } from '../api/client';
import type { MenuItemWithOptions } from './MenuOptionsModal';

const MENU_CATEGORIES = ['Main', 'Appetizer', 'Drink', 'Dessert', 'Souvenir'] as const;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export type MenuFormPayload = {
  name: string;
  price: number;
  category: string;
  imageDataUrl?: string;
  clearImage?: boolean;
  /** สูตรวัตถุดิบต่อ 1 หน่วยขาย — บันทึกหลังสร้าง/แก้เมนู */
  recipeLines?: { inventoryItemId: string; qtyPerUnit: number }[];
};

type RecipeDraftRow = { rowKey: string; inventoryItemId: string; qtyPerUnit: string };

export const MenuEditModal: React.FC<{
  open: boolean;
  mode: 'create' | 'edit';
  item: MenuItemWithOptions | null;
  /** รายการสต็อกสำหรับเลือกในสูตร — โหลดจาก API เมื่อเปิดแก้เมนู */
  stockItems: InventoryItem[];
  onClose: () => void;
  onSubmit: (id: string | null, payload: MenuFormPayload) => Promise<void>;
  busy?: boolean;
}> = ({ open, mode, item, stockItems, onClose, onSubmit, busy = false }) => {
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [category, setCategory] = useState<string>(MENU_CATEGORIES[0]);
  const [preview, setPreview] = useState<string | null>(null);
  const [pickedDataUrl, setPickedDataUrl] = useState<string | null>(null);
  const [clearImage, setClearImage] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [recipeDraft, setRecipeDraft] = useState<RecipeDraftRow[]>([]);
  const [recipeLoading, setRecipeLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLocalError(null);
    if (mode === 'edit' && item) {
      setName(item.name);
      setPrice(String(item.price));
      setCategory(MENU_CATEGORIES.includes(item.category as (typeof MENU_CATEGORIES)[number]) ? item.category : MENU_CATEGORIES[0]);
      setPreview(item.imageUrl ? menuImageSrc(item.imageUrl) : null);
      setPickedDataUrl(null);
      setClearImage(false);
      setRecipeLoading(true);
      setRecipeDraft([]);
      void getMenuRecipe(item.id)
        .then((lines) => {
          setRecipeDraft(
            lines.map((l) => ({
              rowKey: l.id,
              inventoryItemId: l.inventoryItemId,
              qtyPerUnit: String(l.qtyPerUnit),
            }))
          );
        })
        .catch(() => setRecipeDraft([]))
        .finally(() => setRecipeLoading(false));
    } else {
      setName('');
      setPrice('');
      setCategory(MENU_CATEGORIES[0]);
      setPreview(null);
      setPickedDataUrl(null);
      setClearImage(false);
      setRecipeDraft([]);
      setRecipeLoading(false);
    }
  }, [open, mode, item]);

  if (!open) return null;

  const displayImg = pickedDataUrl ?? (clearImage ? null : preview);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError(null);
    const n = name.trim();
    const p = Number(price);
    if (!n) {
      setLocalError('กรอกชื่อเมนู');
      return;
    }
    if (Number.isNaN(p) || p < 0) {
      setLocalError('ราคาไม่ถูกต้อง');
      return;
    }
    const seenInv = new Set<string>();
    const recipeLines: { inventoryItemId: string; qtyPerUnit: number }[] = [];
    for (const row of recipeDraft) {
      const iid = row.inventoryItemId.trim();
      if (!iid) continue;
      const q = Number(row.qtyPerUnit);
      if (Number.isNaN(q) || q <= 0) {
        setLocalError('ปริมาณวัตถุดิบต้องมากกว่า 0');
        return;
      }
      if (seenInv.has(iid)) {
        setLocalError('ห้ามเลือกวัตถุดิบซ้ำในสูตร');
        return;
      }
      seenInv.add(iid);
      recipeLines.push({ inventoryItemId: iid, qtyPerUnit: q });
    }
    const payload: MenuFormPayload = { name: n, price: p, category, recipeLines };
    if (pickedDataUrl) payload.imageDataUrl = pickedDataUrl;
    if (mode === 'edit' && clearImage && !pickedDataUrl) payload.clearImage = true;
    try {
      await onSubmit(mode === 'edit' && item ? item.id : null, payload);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <motion.div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={(ev) => ev.target === ev.currentTarget && !busy && onClose()}
    >
      <motion.div
        className="relative max-h-[min(92vh,880px)] w-full max-w-lg overflow-y-auto rounded-[28px] bg-white shadow-2xl"
        initial={{ scale: 0.96, y: 12 }}
        animate={{ scale: 1, y: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          className="absolute right-4 top-4 rounded-full p-2 text-stone-400 hover:bg-stone-100 hover:text-stone-700 disabled:opacity-50"
          aria-label="ปิด"
        >
          <X size={20} />
        </button>
        <form onSubmit={handleSubmit} className="p-6 pt-10">
          <h3 className="text-lg font-black text-stone-900">
            {mode === 'create' ? 'เพิ่มเมนู' : 'แก้ไขเมนู'}
          </h3>
          <p className="mt-1 text-xs text-stone-500">อัปโหลดรูป (JPEG/PNG/WebP/GIF) สูงสุด ~2MB</p>

          <div className="mt-5 space-y-4">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-stone-400">ชื่อ</label>
              <input
                className="w-full rounded-xl border border-stone-200 px-4 py-3 text-stone-900"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={busy}
                placeholder="ชื่อรายการ"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-stone-400">ราคา (บาท)</label>
              <input
                type="number"
                min={0}
                step={1}
                className="w-full rounded-xl border border-stone-200 px-4 py-3 font-mono text-stone-900"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                disabled={busy}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-stone-400">หมวด</label>
              <select
                className="w-full rounded-xl border border-stone-200 bg-white px-4 py-3 text-stone-900"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                disabled={busy}
              >
                {MENU_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-stone-400">รูปภาพ</label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                disabled={busy}
                className="block w-full text-sm text-stone-600 file:mr-3 file:rounded-lg file:border-0 file:bg-stone-900 file:px-4 file:py-2 file:text-sm file:font-bold file:text-white"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  if (f.size > 2 * 1024 * 1024) {
                    setLocalError('ไฟล์ใหญ่เกิน 2MB');
                    return;
                  }
                  try {
                    const dataUrl = await readFileAsDataUrl(f);
                    setPickedDataUrl(dataUrl);
                    setClearImage(false);
                    setLocalError(null);
                  } catch {
                    setLocalError('อ่านไฟล์ไม่ได้');
                  }
                }}
              />
              {mode === 'edit' && item?.imageUrl && !pickedDataUrl && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setClearImage(true);
                    setPreview(null);
                  }}
                  className="mt-2 text-xs font-bold text-red-600 hover:underline disabled:opacity-50"
                >
                  ลบรูปเดิม
                </button>
              )}
            </div>
            {displayImg && (
              <div className="overflow-hidden rounded-2xl border border-stone-100 bg-stone-50">
                <img src={displayImg} alt="" className="aspect-video w-full object-cover" />
              </div>
            )}

            <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold uppercase text-amber-900">
                  วัตถุดิบจากสต็อก (ต่อ 1 หน่วยขาย)
                </label>
                <button
                  type="button"
                  disabled={busy || stockItems.length === 0}
                  onClick={() =>
                    setRecipeDraft((prev) => [
                      ...prev,
                      {
                        rowKey: `new-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                        inventoryItemId: '',
                        qtyPerUnit: '1',
                      },
                    ])
                  }
                  className="rounded-lg bg-amber-600 px-2 py-1 text-xs font-bold text-white disabled:opacity-40"
                >
                  + แถว
                </button>
              </div>
              <p className="mb-3 text-[11px] text-amber-900/80">
                เลือกจากรายการสต็อก — ขาย 1 ที่เมนูนี้จะหักสต็อกตามปริมาณที่ใส่ (ถ้าไม่ใส่สูตร ระบบยังใช้แบบเชื่อมจากหน้า Stock ได้)
              </p>
              {recipeLoading && mode === 'edit' && (
                <p className="text-xs text-stone-500">กำลังโหลดสูตร…</p>
              )}
              {stockItems.length === 0 && !recipeLoading && (
                <p className="text-xs text-stone-500">
                  ยังไม่มีข้อมูลสต็อก — เปิดแท็บ Stock ครั้งหนึ่งหรือเพิ่มรายการสต็อกก่อน
                </p>
              )}
              <ul className="space-y-2">
                {recipeDraft.map((row) => (
                  <li key={row.rowKey} className="flex flex-wrap items-end gap-2 rounded-xl bg-white p-2 shadow-sm">
                    <div className="min-w-[140px] flex-1">
                      <span className="mb-0.5 block text-[10px] font-bold text-stone-400">วัตถุดิบ</span>
                      <select
                        className="w-full rounded-lg border border-stone-200 px-2 py-2 text-sm"
                        disabled={busy}
                        value={row.inventoryItemId}
                        onChange={(e) =>
                          setRecipeDraft((prev) =>
                            prev.map((r) =>
                              r.rowKey === row.rowKey ? { ...r, inventoryItemId: e.target.value } : r
                            )
                          )
                        }
                      >
                        <option value="">— เลือก —</option>
                        {[...stockItems]
                          .sort((a, b) => a.name.localeCompare(b.name, 'th'))
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.unit})
                            </option>
                          ))}
                      </select>
                    </div>
                    <div className="w-24">
                      <span className="mb-0.5 block text-[10px] font-bold text-stone-400">จำนวน/ขาย 1</span>
                      <input
                        type="number"
                        min={0.0001}
                        step="any"
                        className="w-full rounded-lg border border-stone-200 px-2 py-2 text-sm font-mono"
                        disabled={busy}
                        value={row.qtyPerUnit}
                        onChange={(e) =>
                          setRecipeDraft((prev) =>
                            prev.map((r) =>
                              r.rowKey === row.rowKey ? { ...r, qtyPerUnit: e.target.value } : r
                            )
                          )
                        }
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setRecipeDraft((prev) => prev.filter((r) => r.rowKey !== row.rowKey))
                      }
                      className="rounded-lg px-2 py-2 text-xs font-bold text-red-600 hover:bg-red-50"
                    >
                      ลบ
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {localError && <p className="mt-4 text-sm font-medium text-red-600">{localError}</p>}

          <div className="mt-6 flex gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="flex-1 rounded-xl border border-stone-200 py-3 font-bold text-stone-600 hover:bg-stone-50 disabled:opacity-50"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={busy}
              className={cn(
                'flex-1 rounded-xl py-3 font-bold text-white disabled:opacity-60',
                'bg-orange-500 hover:bg-orange-600'
              )}
            >
              {busy ? 'กำลังบันทึก…' : 'บันทึก'}
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
};
