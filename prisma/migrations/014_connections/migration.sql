CREATE TABLE IF NOT EXISTS hissanest.mcp_client (
 id text PRIMARY KEY, can_refresh boolean NOT NULL, label text NOT NULL, redirects text[] NOT NULL, created timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hissanest.mcp_grant ADD COLUMN IF NOT EXISTS refresh_hash text UNIQUE,
 ADD COLUMN IF NOT EXISTS refresh_until timestamptz;
CREATE TABLE IF NOT EXISTS hissanest.mcp_spent (
 digest text PRIMARY KEY, grant_id uuid NOT NULL REFERENCES hissanest.mcp_grant ON DELETE CASCADE
);
CREATE OR REPLACE FUNCTION hissanest.audit_grant() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 prior jsonb; updated jsonb; item hissanest.mcp_grant;
BEGIN
 IF TG_OP<>'INSERT' THEN prior:=jsonb_build_object('scopes',OLD.scopes,'nests',OLD.stays,'client',OLD.client); item:=OLD; END IF;
 IF TG_OP<>'DELETE' THEN updated:=jsonb_build_object('scopes',NEW.scopes,'nests',NEW.stays,'client',NEW.client); item:=NEW; END IF;
 IF prior IS DISTINCT FROM updated THEN
 INSERT INTO hissanest.audit_event(actor,source,operation,entity,before_data,after_data)
 VALUES(item.account,'HissaNest',CASE TG_OP WHEN 'INSERT' THEN 'Access approved' WHEN 'DELETE' THEN 'Access ended' ELSE 'Permissions changed' END,'Connected app',prior,updated);
 END IF;
 RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER hn_grant AFTER INSERT OR UPDATE OF scopes,stays OR DELETE ON hissanest.mcp_grant FOR EACH ROW EXECUTE FUNCTION hissanest.audit_grant();
