-- รันหลัง 01-schema สำหรับโปรเจกต์ที่สร้าง DB ใหม่ทั้งหมด
ALTER TABLE pos_tables ADD COLUMN IF NOT EXISTS floor INTEGER DEFAULT 2;
