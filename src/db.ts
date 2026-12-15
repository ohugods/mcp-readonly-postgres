import pg from "pg";

export interface ReadOnlyDb {
  query(text: string, values: unknown[]): Promise<Record<string, unknown>[]>;
  close(): Promise<void>;
}

/**
 * Every query runs inside a READ ONLY transaction with a statement timeout,
 * so even a misconfigured view cannot write or run forever.
 * Use a database role that only has SELECT on the views you expose.
 */
export function createDb(connectionString: string, statementTimeoutMs: number): ReadOnlyDb {
  const pool = new pg.Pool({ connectionString, max: 4, application_name: "mcp-readonly-postgres" });
  return {
    async query(text, values) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN TRANSACTION READ ONLY");
        await client.query(`SET LOCAL statement_timeout = ${Math.trunc(statementTimeoutMs)}`);
        const res = await client.query(text, values);
        await client.query("COMMIT");
        return res.rows;
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}
