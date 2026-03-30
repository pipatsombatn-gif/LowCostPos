import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '../lib/utils';
import { ZONE_DISPLAY } from './FloorPlan';

const ZONES = ['indoor', 'terrace', 'vip'] as const;

export type TableFormPayload = {
  name: string;
  capacity: number;
  zone: string;
  floor: 2 | 3;
  status?: 'available' | 'reserved';
};

export type TableFormTable = {
  id: string;
  name: string;
  capacity: number;
  zone?: string;
  floor?: number;
  status: string;
};

export const TableFormModal: React.FC<{
  open: boolean;
  mode: 'create' | 'edit';
  table: TableFormTable | null;
  onClose: () => void;
  onSubmit: (id: string | null, payload: TableFormPayload) => Promise<void>;
  busy?: boolean;
}> = ({ open, mode, table, onClose, onSubmit, busy = false }) => {
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState('4');
  const [zone, setZone] = useState<string>('indoor');
  const [floor, setFloor] = useState<2 | 3>(2);
  const [status, setStatus] = useState<'available' | 'reserved'>('available');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLocalError(null);
    if (mode === 'edit' && table) {
      setName(table.name);
      setCapacity(String(table.capacity));
      setZone(ZONES.includes(table.zone as (typeof ZONES)[number]) ? table.zone! : 'indoor');
      setFloor(table.floor === 3 ? 3 : 2);
      setStatus(table.status === 'reserved' ? 'reserved' : 'available');
    } else {
      setName('');
      setCapacity('4');
      setZone('indoor');
      setFloor(2);
      setStatus('available');
    }
  }, [open, mode, table]);

  if (!open) return null;

  const occupied = mode === 'edit' && table?.status === 'occupied';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError(null);
    const n = name.trim();
    const cap = Number(capacity);
    if (!n) {
      setLocalError('กรอกชื่อโต๊ะ');
      return;
    }
    if (Number.isNaN(cap) || cap < 1 || cap > 99) {
      setLocalError('จำนวนที่นั่ง 1–99');
      return;
    }
    const payload: TableFormPayload = { name: n, capacity: cap, zone, floor };
    if (mode === 'edit' && !occupied) {
      payload.status = status;
    }
    try {
      await onSubmit(mode === 'edit' && table ? table.id : null, payload);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <motion.div
      className="fixed inset-0 z-[85] flex items-center justify-center bg-black/40 p-4"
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
            {mode === 'create' ? 'เพิ่มโต๊ะ' : 'แก้ไขโต๊ะ'}
          </h3>
          {occupied && (
            <p className="mt-2 text-xs font-medium text-amber-800">
              โต๊ะนี้มีลูกค้า — แก้ชื่อ/ที่นั่ง/โซน/ชั้นได้ สถานะจะอัปเดตเมื่อปิดบิล
            </p>
          )}

          <div className="mt-5 space-y-4">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-stone-400">ชื่อโต๊ะ</label>
              <input
                className="w-full rounded-xl border border-stone-200 px-4 py-3 text-stone-900"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={busy}
                maxLength={80}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-stone-400">ที่นั่ง</label>
              <input
                type="number"
                min={1}
                max={99}
                className="w-full rounded-xl border border-stone-200 px-4 py-3 font-mono text-stone-900"
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
                disabled={busy}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-stone-400">โซน</label>
              <select
                className="w-full rounded-xl border border-stone-200 bg-white px-4 py-3 text-stone-900"
                value={zone}
                onChange={(e) => setZone(e.target.value)}
                disabled={busy}
              >
                {ZONES.map((z) => (
                  <option key={z} value={z}>
                    {ZONE_DISPLAY[z] ?? z}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-stone-400">ชั้น</label>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setFloor(2)}
                  className={cn(
                    'flex-1 rounded-xl py-3 text-sm font-bold transition-all',
                    floor === 2 ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600'
                  )}
                >
                  ชั้น 2
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setFloor(3)}
                  className={cn(
                    'flex-1 rounded-xl py-3 text-sm font-bold transition-all',
                    floor === 3 ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600'
                  )}
                >
                  ชั้น 3
                </button>
              </div>
            </div>
            {mode === 'edit' && !occupied && (
              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-stone-400">สถานะ</label>
                <select
                  className="w-full rounded-xl border border-stone-200 bg-white px-4 py-3 text-stone-900"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'available' | 'reserved')}
                  disabled={busy}
                >
                  <option value="available">ว่าง</option>
                  <option value="reserved">จอง</option>
                </select>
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
              className="flex-1 rounded-xl bg-orange-500 py-3 font-bold text-white hover:bg-orange-600 disabled:opacity-60"
            >
              {busy ? 'กำลังบันทึก…' : 'บันทึก'}
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
};
