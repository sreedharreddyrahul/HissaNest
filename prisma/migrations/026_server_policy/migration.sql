-- Only the migration operator can install this policy. Existing table privileges
-- still apply. Never infer trust from a role having SELECT or schema USAGE.
DO $$
DECLARE
  backend text := nullif(current_setting('hn.runtime_role', true), '');
  rel record;
BEGIN
  IF backend IS NULL THEN RETURN; END IF;
  IF backend <> 'hissanest_runtime' OR to_regrole(backend) IS NULL THEN
    RAISE EXCEPTION 'Expected a dedicated hissanest_runtime server role';
  END IF;
  FOR rel IN
    SELECT c.oid,c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='hissanest' AND c.relkind='r' AND c.relrowsecurity
  LOOP
    IF NOT EXISTS (SELECT FROM pg_policy WHERE polrelid=rel.oid AND polname='hn_server') THEN
      EXECUTE format('CREATE POLICY hn_server ON hissanest.%I FOR ALL TO %I USING (true) WITH CHECK (true)',rel.relname,backend);
    END IF;
  END LOOP;
END $$;
