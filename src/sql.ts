import { z } from "zod";
import type { Dataset } from "./config.js";

/**
 * Builds parameterized, read-only SQL from a small structured request.
 * The agent never sends SQL: every identifier comes from the allowlist in the config
 * and every value travels as a bind parameter.
 */

export const Scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export const Filter = z.object({
  column: z.string(),
  op: z.enum(["eq", "neq", "gt", "gte", "lt", "lte", "like", "in", "is_null", "not_null"]),
  value: z.union([Scalar, z.array(Scalar).max(100)]).optional(),
});
export type Filter = z.infer<typeof Filter>;

export const QueryRequest = z.object({
  dataset: z.string(),
  columns: z.array(z.string()).min(1).optional(),
  filters: z.array(Filter).max(10).default([]),
  orderBy: z.object({ column: z.string(), direction: z.enum(["asc", "desc"]).default("desc") }).optional(),
  limit: z.number().int().positive().optional(),
});
export type QueryRequest = z.input<typeof QueryRequest>;

export const AggregateRequest = z.object({
  dataset: z.string(),
  fn: z.enum(["count", "sum", "avg", "min", "max"]),
  column: z.string().optional(),
  groupBy: z.string().optional(),
  bucket: z.object({ column: z.string(), unit: z.enum(["day", "week", "month"]) }).optional(),
  filters: z.array(Filter).max(10).default([]),
  limit: z.number().int().positive().max(500).default(100),
});
export type AggregateRequest = z.input<typeof AggregateRequest>;

export class RequestError extends Error {}

export interface BuiltQuery {
  text: string;
  values: unknown[];
}

const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;
const quoteSource = (source: string) => source.split(".").map(quoteIdent).join(".");

function assertColumn(ds: Dataset, column: string, purpose: string): string {
  if (!(column in ds.columns)) {
    throw new RequestError(`Column "${column}" is not available in dataset "${ds.name}" (${purpose}). Available: ${Object.keys(ds.columns).join(", ")}`);
  }
  return quoteIdent(column);
}

function assertNotMasked(ds: Dataset, column: string, purpose: string) {
  if (column in ds.masked) {
    throw new RequestError(`Column "${column}" is masked and cannot be used to ${purpose}.`);
  }
}

const OPS: Record<string, string> = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=", like: "ILIKE" };

function buildWhere(ds: Dataset, filters: Filter[], values: unknown[]): string {
  const parts = filters.map((f) => {
    assertNotMasked(ds, f.column, "filter");
    const col = assertColumn(ds, f.column, "filter");
    switch (f.op) {
      case "is_null":
        return `${col} IS NULL`;
      case "not_null":
        return `${col} IS NOT NULL`;
      case "in": {
        if (!Array.isArray(f.value) || f.value.length === 0) throw new RequestError(`Filter "in" on "${f.column}" needs a non-empty array.`);
        values.push(f.value);
        return `${col} = ANY($${values.length})`;
      }
      default: {
        if (f.value === undefined || Array.isArray(f.value)) throw new RequestError(`Filter "${f.op}" on "${f.column}" needs a single value.`);
        values.push(f.value);
        return `${col} ${OPS[f.op]} $${values.length}`;
      }
    }
  });
  return parts.length ? ` WHERE ${parts.join(" AND ")}` : "";
}

export function buildSelect(ds: Dataset, input: QueryRequest): BuiltQuery {
  const req = QueryRequest.parse(input);
  const values: unknown[] = [];
  const cols = (req.columns ?? Object.keys(ds.columns)).map((c) => assertColumn(ds, c, "select"));
  let sql = `SELECT ${cols.join(", ")} FROM ${quoteSource(ds.source)}`;
  sql += buildWhere(ds, req.filters, values);
  const order = req.orderBy ?? ds.defaultOrder;
  if (order) {
    if (req.orderBy) assertNotMasked(ds, order.column, "sort");
    sql += ` ORDER BY ${assertColumn(ds, order.column, "order")} ${order.direction === "asc" ? "ASC" : "DESC"}`;
  }
  const limit = Math.min(req.limit ?? ds.maxRows, ds.maxRows);
  values.push(limit);
  sql += ` LIMIT $${values.length}`;
  return { text: sql, values };
}

export function buildAggregate(ds: Dataset, input: AggregateRequest): BuiltQuery {
  const req = AggregateRequest.parse(input);
  const values: unknown[] = [];
  let metric: string;
  if (req.fn === "count") {
    metric = req.column ? `COUNT(${assertColumn(ds, req.column, "aggregate")})` : "COUNT(*)";
  } else {
    if (!req.column) throw new RequestError(`"${req.fn}" needs a column.`);
    assertNotMasked(ds, req.column, req.fn);
    metric = `${req.fn.toUpperCase()}(${assertColumn(ds, req.column, "aggregate")})`;
  }
  const keys: string[] = [];
  if (req.bucket) {
    assertNotMasked(ds, req.bucket.column, "bucket");
    keys.push(`date_trunc('${req.bucket.unit}', ${assertColumn(ds, req.bucket.column, "bucket")}) AS "bucket"`);
  }
  if (req.groupBy) {
    assertNotMasked(ds, req.groupBy, "group by");
    keys.push(`${assertColumn(ds, req.groupBy, "group by")} AS ${quoteIdent(req.groupBy)}`);
  }
  let sql = `SELECT ${[...keys, `${metric} AS "value"`].join(", ")} FROM ${quoteSource(ds.source)}`;
  sql += buildWhere(ds, req.filters, values);
  if (keys.length) {
    const positions = keys.map((_, i) => String(i + 1)).join(", ");
    sql += ` GROUP BY ${positions} ORDER BY ${req.bucket ? "1 ASC" : `"value" DESC`}`;
  }
  values.push(req.limit);
  sql += ` LIMIT $${values.length}`;
  return { text: sql, values };
}
