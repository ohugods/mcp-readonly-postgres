# mcp-readonly-postgres

A small [Model Context Protocol](https://modelcontextprotocol.io) server that lets AI agents (Claude Desktop, Claude Code, any MCP client) **read** a PostgreSQL database **safely**.

The agent never writes SQL. It picks a dataset from an allowlist, and the server builds a parameterized query from a structured request.

```text
agent ──► list_datasets / query_dataset / aggregate_dataset
              │
              ▼
     allowlist (config)  ──►  parameterized SQL  ──►  READ ONLY transaction + timeout  ──►  masked rows
```

I built the first version of this pattern for [SpotFlow](https://github.com/ohugods/spotflow-case), so AI agents could answer questions about the operation without write access and without ever seeing customer data in clear text. This repository is a clean, generic rewrite of the idea.

## Why not just give the agent SQL?

| Risk | What this server does |
|:---|:---|
| The agent writes or deletes data | Every query runs in `BEGIN TRANSACTION READ ONLY`, and you connect with a role that only has `SELECT` on a few views. |
| SQL injection through a prompt | No SQL from the agent. Identifiers come from the config allowlist and are quoted; values are bind parameters. |
| Personal data leaks into the model | Columns marked as `email`, `phone`, `name` or `redact` come back masked, and cannot be used to filter, sort or group (so the agent can’t probe for a specific person). |
| A runaway query | `statement_timeout` per query and a `maxRows` cap per dataset. |
| Nobody knows what the agent looked at | An audit line per call on stderr: tool, dataset, rows, time. |

## Tools

| Tool | What it does |
|:---|:---|
| `list_datasets` | Datasets, what each column means, which columns are masked, row cap. |
| `query_dataset` | Rows with filters (`eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `like`, `in`, `is_null`, `not_null`), ordering and limit. |
| `aggregate_dataset` | `count` / `sum` / `avg` / `min` / `max`, grouped by a column and/or bucketed by `day`, `week` or `month`. |

All tools are annotated `readOnlyHint: true`.

## Quick start

1. Create views and a read-only role ([`examples/setup.sql`](examples/setup.sql)).
2. Describe what the agent may see ([`examples/mcp-readonly.config.json`](examples/mcp-readonly.config.json)):

```json
{
  "datasets": [
    {
      "name": "orders",
      "description": "One row per order. Totals in BRL.",
      "source": "agent.orders_v",
      "columns": { "id": "order id", "status": "paid | pending | refunded", "total": "BRL", "created_at": "timestamp", "customer_email": "buyer email" },
      "masked": { "customer_email": "email" },
      "defaultOrder": { "column": "created_at", "direction": "desc" },
      "maxRows": 100
    }
  ]
}
```

3. Build and register it in your MCP client:

```bash
git clone https://github.com/ohugods/mcp-readonly-postgres && cd mcp-readonly-postgres
npm ci && npm run build
```

```json
{
  "mcpServers": {
    "readonly-postgres": {
      "command": "node",
      "args": ["/path/to/mcp-readonly-postgres/dist/index.js"],
      "env": {
        "DATABASE_URL": "postgres://agent_reader:change-me@localhost:5432/app",
        "MCP_READONLY_CONFIG": "/path/to/mcp-readonly.config.json"
      }
    }
  }
}
```

Then ask things like *“how much did paid orders bring in per month this year?”* and the agent calls `aggregate_dataset` with `fn: "sum"`, `bucket: { column: "created_at", unit: "month" }`.

## Example

```jsonc
// query_dataset { "dataset": "orders", "limit": 2 }
[
  { "id": 3, "status": "refunded", "total": "40", "created_at": "2026-12-05T00:00:00.000Z", "customer_email": "c***@l***.com" },
  { "id": 2, "status": "paid",     "total": "80", "created_at": "2026-12-01T00:00:00.000Z", "customer_email": "b**@l***.com" }
]
```

## Development

```bash
npm ci
npm test          # SQL builder, masking, config validation and the MCP server over an in-memory transport
npm run typecheck
```

```text
src/
  config.ts   config schema (zod): identifiers, masks, caps
  sql.ts      structured request ──► parameterized SQL
  mask.ts     email / phone / name / redact
  db.ts       pg pool, READ ONLY transaction, statement_timeout
  server.ts   MCP tools
  index.ts    stdio entry point
```

## License

MIT · [Hugo Dalmasio](https://github.com/ohugods) · [Dalmasio](https://dalmasio.dev)
