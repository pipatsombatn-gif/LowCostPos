export type QueryResult = { rows: Record<string, unknown>[] };

export type DbClient = {
  query: (text: string, params?: unknown[]) => Promise<QueryResult>;
  release: () => void;
};

export type Db = {
  query: (text: string, params?: unknown[]) => Promise<QueryResult>;
  connect: () => Promise<DbClient>;
};
