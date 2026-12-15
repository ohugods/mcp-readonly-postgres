import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import type { ReadOnlyDb } from "../src/db.js";
import { createServer } from "../src/server.js";
import { config } from "./fixtures.js";

async function connect(rows: Record<string, unknown>[]) {
  const calls: { text: string; values: unknown[] }[] = [];
  const db: ReadOnlyDb = {
    query: async (text, values) => (calls.push({ text, values }), rows),
    close: async () => {},
  };
  const server = createServer(config, db);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0.0.0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, calls };
}

const body = (res: unknown) => JSON.parse((res as { content: { text: string }[] }).content[0]!.text);

describe("MCP server", () => {
  it("exposes three read-only tools", async () => {
    const { client } = await connect([]);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["aggregate_dataset", "list_datasets", "query_dataset"]);
    expect(tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
  });

  it("returns rows with masked columns masked", async () => {
    const { client, calls } = await connect([{ id: 1, customer_email: "joao@empresa.com" }]);
    const res = await client.callTool({ name: "query_dataset", arguments: { dataset: "orders", columns: ["id", "customer_email"] } });
    expect(body(res)).toEqual([{ id: 1, customer_email: "j***@e******.com" }]);
    expect(calls[0]!.text).toContain('FROM "agent"."orders_v"');
  });

  it("turns bad requests into tool errors without touching the database", async () => {
    const { client, calls } = await connect([]);
    const res = await client.callTool({ name: "query_dataset", arguments: { dataset: "users" } });
    expect(res.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });
});
