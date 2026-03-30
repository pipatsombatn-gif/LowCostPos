-- สูตรเมนู (วัตถุดิบต่อ 1 หน่วยขาย) — DB ใหม่
CREATE TABLE IF NOT EXISTS pos_menu_recipe_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_item_id UUID NOT NULL REFERENCES pos_menu(id) ON DELETE CASCADE,
  inventory_item_id UUID NOT NULL REFERENCES pos_inventory_items(id) ON DELETE CASCADE,
  qty_per_unit NUMERIC(14, 4) NOT NULL,
  UNIQUE (menu_item_id, inventory_item_id)
);

CREATE INDEX IF NOT EXISTS idx_menu_recipe_menu ON pos_menu_recipe_lines (menu_item_id);
