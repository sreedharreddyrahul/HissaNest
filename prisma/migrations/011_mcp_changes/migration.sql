-- Dev MCP issuer only. A grant owns all pending reviews and retry keys.
CREATE TABLE hissanest.mcp_change (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 grant_id uuid NOT NULL REFERENCES hissanest.mcp_grant ON DELETE CASCADE,
 intent uuid NOT NULL,
 tool text NOT NULL,
 args jsonb NOT NULL,
 effects jsonb NOT NULL,
 expires timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPLIED','REJECTED','STALE')),
 receipt jsonb,
 UNIQUE (grant_id,intent)
);
