-- Expose only what the agent needs, through views, to a role that can only read them.
CREATE SCHEMA IF NOT EXISTS agent;

CREATE OR REPLACE VIEW agent.orders_v AS
SELECT id, status, total, created_at, customer_email
FROM public.orders;

CREATE ROLE agent_reader LOGIN PASSWORD 'change-me';
GRANT USAGE ON SCHEMA agent TO agent_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA agent TO agent_reader;
-- No grants on public: the agent cannot see the base tables at all.
