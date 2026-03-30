/**
 * ลบโฟลเดอร์แคช/บิลด์ในโปรเจกต์ (ใช้ได้ทั้ง Windows / macOS / Linux)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const paths = [
  'dist',
  'node_modules/.vite',
  'node_modules/.cache',
  'server/node_modules/.cache',
  'server/node_modules/.vite',
];

for (const rel of paths) {
  const p = path.join(root, rel);
  try {
    fs.rmSync(p, { recursive: true, force: true });
    console.log('removed:', rel);
  } catch {
    // ไม่มีโฟลเดอร์ = ข้าม
  }
}

console.log('Done.');
