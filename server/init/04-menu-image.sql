-- เพิ่มคอลัมน์รูปเมนูสำหรับฐานข้อมูลที่สร้างจากสคริปต์ init รุ่นเก่า (แอปจะ migrate เพิ่มอีกชั้นด้วย)
ALTER TABLE pos_menu ADD COLUMN IF NOT EXISTS image_url TEXT;
