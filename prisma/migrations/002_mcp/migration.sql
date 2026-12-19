CREATE TABLE hissanest.mcp_grant (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account uuid NOT NULL REFERENCES hissanest."Account",
 client text NOT NULL, resource text NOT NULL, scopes text[] NOT NULL, stays uuid[] NOT NULL,
 challenge text NOT NULL, redirect text NOT NULL,
 code text UNIQUE, access text UNIQUE, expires timestamptz NOT NULL,
 created timestamptz NOT NULL DEFAULT now(), last_used timestamptz
);
CREATE INDEX mcp_expiry ON hissanest.mcp_grant(expires);
CREATE TABLE hissanest.mcp_ticket (
 hash text PRIMARY KEY, grant_id uuid NOT NULL REFERENCES hissanest.mcp_grant ON DELETE CASCADE,
 digest text NOT NULL, expires timestamptz NOT NULL
);
CREATE INDEX ticket_expiry ON hissanest.mcp_ticket(expires);
