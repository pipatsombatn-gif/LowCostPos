import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { motion } from 'motion/react';
import { cn, formatCurrency } from '../lib/utils';

export interface MenuOptionGroup {
  name: string;
  choices: { name: string; extraPrice: number }[];
}

export interface MenuItemWithOptions {
  id: string;
  name: string;
  price: number;
  category: string;
  options?: MenuOptionGroup[];
  /** path เช่น /menu-images/uuid.jpg จาก API */
  imageUrl?: string | null;
}

function defaultSelections(groups: MenuOptionGroup[]): Record<string, string> {
  const o: Record<string, string> = {};
  for (const g of groups) {
    o[g.name] = g.choices[0]?.name ?? '';
  }
  return o;
}

export function unitPriceWithOptions(
  base: number,
  groups: MenuOptionGroup[] | undefined,
  selected: Record<string, string>
): number {
  if (!groups?.length) return base;
  let extra = 0;
  for (const g of groups) {
    const choiceName = selected[g.name];
    const c = g.choices.find((x) => x.name === choiceName);
    if (c) extra += c.extraPrice;
  }
  return base + extra;
}

export const MenuOptionsModal: React.FC<{
  item: MenuItemWithOptions;
  onClose: () => void;
  onConfirm: (selected: Record<string, string>) => void;
}> = ({ item, onClose, onConfirm }) => {
  const groups = item.options ?? [];
  const [sel, setSel] = useState<Record<string, string>>(() => defaultSelections(groups));

  const unit = useMemo(() => unitPriceWithOptions(item.price, item.options, sel), [item, sel]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
      <motion.div
        initial={{ scale: 0.94, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="max-h-[min(90vh,640px)] w-full max-w-md overflow-hidden rounded-[32px] bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-stone-100 p-6">
          <div>
            <h3 className="text-lg font-bold">{item.name}</h3>
            <p className="text-sm text-orange-600">{formatCurrency(unit)} / จาน</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-full p-2 text-stone-400 hover:bg-stone-100">
            <X size={22} />
          </button>
        </div>

        <div className="max-h-[50vh] space-y-6 overflow-auto p-6">
          {groups.map((g) => (
            <div key={g.name}>
              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-stone-400">{g.name}</p>
              <div className="flex flex-wrap gap-2">
                {g.choices.map((c) => (
                  <button
                    key={c.name}
                    type="button"
                    onClick={() => setSel((s) => ({ ...s, [g.name]: c.name }))}
                    className={cn(
                      'rounded-2xl border-2 px-4 py-2 text-left text-sm font-semibold transition-all',
                      sel[g.name] === c.name
                        ? 'border-stone-900 bg-stone-900 text-white'
                        : 'border-stone-100 bg-stone-50 text-stone-600 hover:border-stone-200'
                    )}
                  >
                    <span>{c.name}</span>
                    {c.extraPrice > 0 && (
                      <span className="mt-0.5 block text-[10px] font-medium opacity-80">
                        +{formatCurrency(c.extraPrice)}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="border-t border-stone-100 p-6">
          <button
            type="button"
            onClick={() => onConfirm(sel)}
            className="w-full rounded-2xl bg-orange-500 py-4 text-lg font-bold text-white shadow-lg shadow-orange-100 transition-colors hover:bg-orange-600"
          >
            เพิ่มลงตะกร้า
          </button>
        </div>
      </motion.div>
    </div>
  );
};
