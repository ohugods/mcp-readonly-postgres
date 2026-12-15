#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db.js";
import { createServer } from "./server.js";

const configPath = process.env.MCP_READONLY_CONFIG ?? "mcp-readonly.config.json";
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is required (use a role that only has SELECT on the exposed views).");
  process.exit(1);
}

const config = loadConfig(configPath);
const db = createDb(databaseUrl, config.statementTimeoutMs);
// stdout carries the MCP protocol, so the audit trail goes to stderr.
const audit = (event: Record<string, unknown>) => console.error(JSON.stringify({ at: new Date().toISOString(), ...event }));
const server = createServer(config, db, audit);

await server.connect(new StdioServerTransport());
audit({ event: "ready", datasets: config.datasets.map((d) => d.name) });

const shutdown = async () => {
  await db.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
