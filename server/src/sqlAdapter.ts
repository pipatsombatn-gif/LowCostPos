/** แปลง SQL แบบ Postgres ($1, ::jsonb) ให้ใช้กับ SQLite (? ไม่มี cast) */
export function pgSqlToSqlite(sql: string): string {
  return sql
    .replace(/::jsonb/gi, '')
    .replace(/::int/gi, '')
    .replace(/::uuid/gi, '')
    .replace(/\$(\d+)/g, '?');
}
