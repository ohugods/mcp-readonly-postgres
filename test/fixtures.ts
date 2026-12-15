import { ConfigSchema } from "../src/config.js";

export const config = ConfigSchema.parse({
  statementTimeoutMs: 3000,
  datasets: [
    {
      name: "orders",
      description: "One row per order",
      source: "agent.orders_v",
      columns: { id: "order id", status: "paid | pending | refunded", total: "BRL", created_at: "timestamp", customer_email: "buyer email" },
      masked: { customer_email: "email" },
      defaultOrder: { column: "created_at", direction: "desc" },
      maxRows: 50,
    },
  ],
});
export const orders = config.datasets[0]!;
