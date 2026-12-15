import { readFileSync } from "node:fs";
import { z } from "zod";

const identifier = z
  .string()
  .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, "must be a plain SQL identifier (letters, digits, underscore)");

export const MaskKind = z.enum(["email", "phone", "name", "redact"]);
export type MaskKind = z.infer<typeof MaskKind>;

export const DatasetSchema = z.object({
  /** Name the agent sees. */
  name: identifier,
  description: z.string().min(1),
  /** Schema-qualified table or view, e.g. "public.orders". Prefer views made for agents. */
  source: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]*(\.[a-zA-Z_][a-zA-Z0-9_]*)?$/),
  /** Only these columns can be selected, filtered, ordered or grouped. */
  columns: z.record(identifier, z.string().describe("what the column means")).refine((c) => Object.keys(c).length > 0, "at least one column"),
  /** Columns that are returned masked, never in clear text. */
  masked: z.record(identifier, MaskKind).default({}),
  defaultOrder: z.object({ column: identifier, direction: z.enum(["asc", "desc"]).default("desc") }).optional(),
  maxRows: z.number().int().positive().max(1000).default(100),
});
export type Dataset = z.infer<typeof DatasetSchema>;

export const ConfigSchema = z.object({
  statementTimeoutMs: z.number().int().positive().max(60_000).default(5_000),
  datasets: z.array(DatasetSchema).min(1),
}).superRefine((cfg, ctx) => {
  const seen = new Set<string>();
  for (const [i, d] of cfg.datasets.entries()) {
    if (seen.has(d.name)) ctx.addIssue({ code: "custom", path: ["datasets", i, "name"], message: `duplicate dataset "${d.name}"` });
    seen.add(d.name);
    for (const col of Object.keys(d.masked)) {
      if (!(col in d.columns)) ctx.addIssue({ code: "custom", path: ["datasets", i, "masked", col], message: `masked column "${col}" is not in columns` });
    }
    if (d.defaultOrder && !(d.defaultOrder.column in d.columns)) {
      ctx.addIssue({ code: "custom", path: ["datasets", i, "defaultOrder"], message: `order column "${d.defaultOrder.column}" is not in columns` });
    }
  }
});
export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(path: string): Config {
  const raw = JSON.parse(readFileSync(path, "utf8"));
  return ConfigSchema.parse(raw);
}
