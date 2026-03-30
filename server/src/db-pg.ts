import pg from 'pg';
import type { Db, DbClient, QueryResult } from './dbTypes.js';

const { Pool } = pg;

export function createPgDb(connectionString: string): Db {
  const pool = new Pool({ connectionString });
  return {
    query(text: string, params?: unknown[]): Promise<QueryResult> {
      return pool.query(text, params ?? []).then((r) => ({ rows: r.rows as Record<string, unknown>[] }));
    },
    async connect(): Promise<DbClient> {
      const client = await pool.connect();
      return {
        query(t: string, p?: unknown[]) {
          return client.query(t, p ?? []).then((r) => ({ rows: r.rows as Record<string, unknown>[] }));
        },
        release() {
          client.release();
        },
      };
    },
  };
}
