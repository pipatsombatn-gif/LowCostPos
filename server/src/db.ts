import path from 'path';
import { createPgDb } from './db-pg.js';
import type { Db } from './dbTypes.js';

export type DbBundle = { db: Db; isSqlite: boolean };

/**
 * มี DATABASE_URL แบบ postgres → ใช้ Postgres (Docker / production)
 * ไม่มี → ใช้ SQLite ไฟล์ในโฟลเดอร์ data/ (dev ไม่ต้องติดตั้ง Postgres / Docker)
 *
 * โหลด db-sqlite / node:sqlite เฉพาะเมื่อใช้ SQLite — ใน Docker (Postgres) จะได้ไม่ import node:sqlite
 * ซึ่งบาง image/OS ทำให้ process ล้มก่อน bind พอร์ต
 */
export async function createDb(): Promise<DbBundle> {
  const url = process.env.DATABASE_URL?.trim();
  if (url && url.startsWith('postgres')) {
    return { db: createPgDb(url), isSqlite: false };
  }
  const { createSqliteDb } = await import('./db-sqlite.js');
  const sqlitePath =
    process.env.SQLITE_PATH || path.join(process.cwd(), 'data', 'croco-pos.sqlite');
  return { db: createSqliteDb(sqlitePath), isSqlite: true };
}
