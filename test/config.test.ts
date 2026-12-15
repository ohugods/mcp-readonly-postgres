import { describe, expect, it } from "vitest";
import { ConfigSchema } from "../src/config.js";

const base = { name: "orders", description: "x", source: "public.orders", columns: { id: "id" } };

describe("ConfigSchema", () => {
  it("applies safe defaults", () => {
    const cfg = ConfigSchema.parse({ datasets: [base] });
    expect(cfg.statementTimeoutMs).toBe(5000);
    expect(cfg.datasets[0]!.maxRows).toBe(100);
  });
  it("rejects identifiers that are not plain SQL names", () => {
    expect(() => ConfigSchema.parse({ datasets: [{ ...base, source: "orders; drop table x" }] })).toThrow();
    expect(() => ConfigSchema.parse({ datasets: [{ ...base, columns: { "a b": "x" } }] })).toThrow();
  });
  it("rejects masked or order columns that are not exposed", () => {
    expect(() => ConfigSchema.parse({ datasets: [{ ...base, masked: { email: "email" } }] })).toThrow(/not in columns/);
    expect(() => ConfigSchema.parse({ datasets: [{ ...base, defaultOrder: { column: "created_at" } }] })).toThrow(/not in columns/);
  });
  it("rejects duplicate dataset names", () => {
    expect(() => ConfigSchema.parse({ datasets: [base, base] })).toThrow(/duplicate/);
  });
});
