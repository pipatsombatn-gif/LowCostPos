CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE pos_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE pos_tables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'available',
  capacity INT NOT NULL,
  zone TEXT DEFAULT 'indoor',
  layout_x DOUBLE PRECISION DEFAULT 50,
  layout_y DOUBLE PRECISION DEFAULT 50,
  floor INT DEFAULT 2,
  current_order_id UUID
);

CREATE TABLE pos_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id UUID REFERENCES pos_tables(id),
  table_name TEXT,
  status VARCHAR(20) NOT NULL,
  items JSONB NOT NULL DEFAULT '[]',
  subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0,
  discount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  payment_method TEXT,
  is_member BOOLEAN DEFAULT false,
  promotion_applied JSONB,
  cash_received NUMERIC(14, 2),
  order_channel VARCHAR(24) NOT NULL DEFAULT 'dine_in',
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE pos_menu (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  price NUMERIC(14, 2) NOT NULL,
  category TEXT NOT NULL,
  options JSONB,
  image_url TEXT
);

CREATE TABLE pos_promotions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  type VARCHAR(20) NOT NULL,
  value NUMERIC(14, 4) NOT NULL,
  active BOOLEAN DEFAULT true,
  member_only BOOLEAN DEFAULT false,
  time_windows JSONB,
  days_of_week INT[]
);

CREATE INDEX idx_pos_orders_created ON pos_orders (created_at DESC);
