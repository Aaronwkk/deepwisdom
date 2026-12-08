import { Pool, type PoolClient } from "pg";

const globalDatabase = globalThis as typeof globalThis & { atomsPool?: Pool };

export function database(): Pool {
  if (!process.env.DATABASE_URL)
    throw new Error("请配置 DATABASE_URL 并执行数据库迁移。");
  globalDatabase.atomsPool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 6,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 15_000,
  });
  return globalDatabase.atomsPool;
}

export async function transaction<T>(
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await database().connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
