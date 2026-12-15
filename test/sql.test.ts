import { describe, expect, it } from "vitest";
import { buildAggregate, buildSelect, RequestError } from "../src/sql.js";
import { orders } from "./fixtures.js";

describe("buildSelect", () => {
  it("selects every allowed column with the default order and the dataset row cap", () => {
    const q = buildSelect(orders, { dataset: "orders" });
    expect(q.text).toBe(
      'SELECT "id", "status", "total", "created_at", "customer_email" FROM "agent"."orders_v" ORDER BY "created_at" DESC LIMIT $1',
    );
    expect(q.values).toEqual([50]);
  });

  it("binds every filter value as a parameter", () => {
    const q = buildSelect(orders, {
      dataset: "orders",
      columns: ["id", "total"],
      filters: [
        { column: "status", op: "in", value: ["paid", "refunded"] },
        { column: "total", op: "gte", value: 100 },
        { column: "created_at", op: "not_null" },
      ],
      orderBy: { column: "total", direction: "asc" },
      limit: 10,
    });
    expect(q.text).toBe(
      'SELECT "id", "total" FROM "agent"."orders_v" WHERE "status" = ANY($1) AND "total" >= $2 AND "created_at" IS NOT NULL ORDER BY "total" ASC LIMIT $3',
    );
    expect(q.values).toEqual([["paid", "refunded"], 100, 10]);
  });

  it("never lets the limit go above maxRows", () => {
    expect(buildSelect(orders, { dataset: "orders", limit: 10_000 }).values.at(-1)).toBe(50);
  });

  it("rejects columns outside the allowlist, including injection attempts", () => {
    expect(() => buildSelect(orders, { dataset: "orders", columns: ["password"] })).toThrow(RequestError);
    expect(() => buildSelect(orders, { dataset: "orders", columns: ['id"; DROP TABLE orders; --'] })).toThrow(RequestError);
    expect(() => buildSelect(orders, { dataset: "orders", filters: [{ column: "1=1 OR id", op: "eq", value: 1 }] })).toThrow(RequestError);
  });

  it("does not allow filtering or sorting by masked columns", () => {
    expect(() =>
      buildSelect(orders, { dataset: "orders", filters: [{ column: "customer_email", op: "eq", value: "a@b.com" }] }),
    ).toThrow(/masked/);
    expect(() => buildSelect(orders, { dataset: "orders", orderBy: { column: "customer_email", direction: "asc" } })).toThrow(/masked/);
  });

  it("validates filter values", () => {
    expect(() => buildSelect(orders, { dataset: "orders", filters: [{ column: "status", op: "in", value: [] }] })).toThrow(/non-empty/);
    expect(() => buildSelect(orders, { dataset: "orders", filters: [{ column: "status", op: "eq" }] })).toThrow(/single value/);
  });
});

describe("buildAggregate", () => {
  it("buckets by month and aggregates", () => {
    const q = buildAggregate(orders, {
      dataset: "orders",
      fn: "sum",
      column: "total",
      bucket: { column: "created_at", unit: "month" },
      filters: [{ column: "status", op: "eq", value: "paid" }],
    });
    expect(q.text).toBe(
      `SELECT date_trunc('month', "created_at") AS "bucket", SUM("total") AS "value" FROM "agent"."orders_v" WHERE "status" = $1 GROUP BY 1 ORDER BY 1 ASC LIMIT $2`,
    );
    expect(q.values).toEqual(["paid", 100]);
  });

  it("groups by a column and orders by value", () => {
    const q = buildAggregate(orders, { dataset: "orders", fn: "count", groupBy: "status" });
    expect(q.text).toBe('SELECT "status" AS "status", COUNT(*) AS "value" FROM "agent"."orders_v" GROUP BY 1 ORDER BY "value" DESC LIMIT $1');
  });

  it("allows only count on masked columns", () => {
    expect(buildAggregate(orders, { dataset: "orders", fn: "count", column: "customer_email" }).text).toContain('COUNT("customer_email")');
    expect(() => buildAggregate(orders, { dataset: "orders", fn: "max", column: "customer_email" })).toThrow(/masked/);
    expect(() => buildAggregate(orders, { dataset: "orders", fn: "count", groupBy: "customer_email" })).toThrow(/masked/);
  });

  it("requires a column for sum/avg/min/max", () => {
    expect(() => buildAggregate(orders, { dataset: "orders", fn: "avg" })).toThrow(/needs a column/);
  });
});
