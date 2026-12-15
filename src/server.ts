import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Config, Dataset } from "./config.js";
import type { ReadOnlyDb } from "./db.js";
import { maskRow } from "./mask.js";
import { AggregateRequest, buildAggregate, buildSelect, Filter, QueryRequest, RequestError } from "./sql.js";

type Audit = (event: Record<string, unknown>) => void;

const text = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] });
const fail = (message: string) => ({ content: [{ type: "text" as const, text: message }], isError: true });

export function createServer(config: Config, db: ReadOnlyDb, audit: Audit = () => {}) {
  const server = new McpServer({ name: "mcp-readonly-postgres", version: "0.1.0" });
  const byName = new Map(config.datasets.map((d) => [d.name, d]));

  const getDataset = (name: string): Dataset => {
    const ds = byName.get(name);
    if (!ds) throw new RequestError(`Unknown dataset "${name}". Call list_datasets first.`);
    return ds;
  };

  async function run(tool: string, ds: Dataset, built: { text: string; values: unknown[] }) {
    const started = Date.now();
    const rows = await db.query(built.text, built.values);
    audit({ tool, dataset: ds.name, rows: rows.length, ms: Date.now() - started });
    return rows.map((r) => maskRow(r, ds.masked));
  }

  const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

  server.registerTool(
    "list_datasets",
    {
      title: "List datasets",
      description: "Lists the datasets this server exposes, with what each column means and which columns are masked.",
      inputSchema: {},
      annotations: readOnly,
    },
    async () =>
      text(
        config.datasets.map((d) => ({
          name: d.name,
          description: d.description,
          columns: d.columns,
          masked: Object.keys(d.masked),
          maxRows: d.maxRows,
        })),
      ),
  );

  server.registerTool(
    "query_dataset",
    {
      title: "Query a dataset",
      description:
        "Reads rows from one dataset with optional filters, ordering and limit. No SQL: only columns listed by list_datasets. Masked columns come back masked and cannot be filtered or sorted.",
      inputSchema: {
        dataset: z.string(),
        columns: z.array(z.string()).optional(),
        filters: z.array(Filter).max(10).optional(),
        orderBy: z.object({ column: z.string(), direction: z.enum(["asc", "desc"]).optional() }).optional(),
        limit: z.number().int().positive().optional(),
      },
      annotations: readOnly,
    },
    async (args) => {
      try {
        const req = QueryRequest.parse(args);
        const ds = getDataset(req.dataset);
        return text(await run("query_dataset", ds, buildSelect(ds, req)));
      } catch (err) {
        if (err instanceof RequestError || err instanceof z.ZodError) return fail(err.message);
        audit({ tool: "query_dataset", error: (err as Error).message });
        return fail("The query failed on the database. Try fewer filters or a smaller limit.");
      }
    },
  );

  server.registerTool(
    "aggregate_dataset",
    {
      title: "Aggregate a dataset",
      description:
        "count / sum / avg / min / max over one dataset, optionally grouped by a column and/or bucketed by day, week or month on a date column.",
      inputSchema: {
        dataset: z.string(),
        fn: z.enum(["count", "sum", "avg", "min", "max"]),
        column: z.string().optional(),
        groupBy: z.string().optional(),
        bucket: z.object({ column: z.string(), unit: z.enum(["day", "week", "month"]) }).optional(),
        filters: z.array(Filter).max(10).optional(),
        limit: z.number().int().positive().max(500).optional(),
      },
      annotations: readOnly,
    },
    async (args) => {
      try {
        const req = AggregateRequest.parse(args);
        const ds = getDataset(req.dataset);
        return text(await run("aggregate_dataset", ds, buildAggregate(ds, req)));
      } catch (err) {
        if (err instanceof RequestError || err instanceof z.ZodError) return fail(err.message);
        audit({ tool: "aggregate_dataset", error: (err as Error).message });
        return fail("The aggregation failed on the database. Check the column types.");
      }
    },
  );

  return server;
}
