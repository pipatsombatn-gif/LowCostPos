import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '../lib/utils';
import { menuImageSrc } from '../api/client';
import type { MenuItemWithOptions } from './MenuOptionsModal';

const MENU_CATEGORIES = ['Main', 'Appetizer', 'Drink', 'Dessert'] as const;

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
};

export const MenuEditModal: React.FC<{
  open: boolean;
  mode: 'create' | 'edit';
  item: MenuItemWithOptions | null;
  onClose: () => void;
  onSubmit: (id: string | null, payload: MenuFormPayload) => Promise<void>;
  busy?: boolean;
}> = ({ open, mode, item, onClose, onSubmit, busy = false }) => {
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [category, setCategory] = useState<string>(MENU_CATEGORIES[0]);
  const [preview, setPreview] = useState<string | null>(null);
  const [pickedDataUrl, setPickedDataUrl] = useState<string | null>(null);
  const [clearImage, setClearImage] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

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
    } else {
      setName('');
      setPrice('');
      setCategory(MENU_CATEGORIES[0]);
      setPreview(null);
      setPickedDataUrl(null);
      setClearImage(false);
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
    const payload: MenuFormPayload = { name: n, price: p, category };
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
        className="relative w-full max-w-md overflow-hidden rounded-[28px] bg-white shadow-2xl"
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
