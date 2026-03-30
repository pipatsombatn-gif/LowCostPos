-- Inventory (สต็อก) — รันครั้งแรกเมื่อสร้าง volume Postgres ใหม่
CREATE TABLE IF NOT EXISTS pos_inventory_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  sku TEXT,
  unit TEXT NOT NULL DEFAULT 'pcs',
  quantity NUMERIC(14, 4) NOT NULL DEFAULT 0,
  reorder_level NUMERIC(14, 4) NOT NULL DEFAULT 0,
  cost_per_unit NUMERIC(14, 4),
  menu_item_id UUID REFERENCES pos_menu(id) ON DELETE SET NULL,
  deduct_per_unit NUMERIC(14, 4) NOT NULL DEFAULT 1,
  notes TEXT DEFAULT '',
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS pos_inventory_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES pos_inventory_items(id) ON DELETE CASCADE,
  delta NUMERIC(14, 4) NOT NULL,
  quantity_after NUMERIC(14, 4) NOT NULL,
  reason TEXT NOT NULL DEFAULT 'adjustment',
  note TEXT DEFAULT '',
  order_id UUID REFERENCES pos_orders(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pos_inv_move_item ON pos_inventory_movements (item_id, created_at DESC);
