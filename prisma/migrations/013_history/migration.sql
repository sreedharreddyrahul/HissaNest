CREATE TABLE IF NOT EXISTS hissanest.audit_event (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, happened timestamptz NOT NULL DEFAULT clock_timestamp(),
 actor uuid, source text NOT NULL, operation text NOT NULL, stay uuid, entity text NOT NULL,
 before_data jsonb, after_data jsonb
);
CREATE INDEX IF NOT EXISTS audit_stay ON hissanest.audit_event(stay,id DESC);
CREATE INDEX IF NOT EXISTS audit_actor ON hissanest.audit_event(actor,id DESC);
CREATE OR REPLACE FUNCTION hissanest.audit_write() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 before_row jsonb; after_row jsonb; item jsonb; nest uuid;
 who uuid := nullif(current_setting('hn.actor',true),'')::uuid;
 source_name text := coalesce(nullif(current_setting('hn.source',true),''),'Database');
 action_name text := coalesce(nullif(current_setting('hn.action',true),''),TG_OP);
BEGIN
 IF TG_TABLE_NAME='Account' THEN
   IF TG_OP='UPDATE' AND OLD.subject IS NOT DISTINCT FROM NEW.subject AND OLD."profilePhoto" IS NOT DISTINCT FROM NEW."profilePhoto" THEN RETURN NULL; END IF;
   who:=coalesce(who,NEW.id);
   after_row:=jsonb_build_object('hasPhoto',NEW."profilePhoto" IS NOT NULL);
   IF TG_OP='INSERT' THEN action_name:='Account created'; END IF;
 ELSE
   IF TG_OP<>'INSERT' THEN before_row:=to_jsonb(OLD)-ARRAY['hash','accountId','confirmedAt']; END IF;
   IF TG_OP<>'DELETE' THEN after_row:=to_jsonb(NEW)-ARRAY['hash','accountId','confirmedAt']; END IF;
   IF TG_TABLE_NAME='StayMember' THEN
     IF before_row IS NOT NULL THEN before_row:=before_row||jsonb_build_object('linked',OLD."accountId" IS NOT NULL); END IF;
     IF after_row IS NOT NULL THEN after_row:=after_row||jsonb_build_object('linked',NEW."accountId" IS NOT NULL); END IF;
   END IF;
   IF before_row IS NOT DISTINCT FROM after_row THEN RETURN NULL; END IF;
   item:=coalesce(after_row,before_row);
   nest:=CASE WHEN TG_TABLE_NAME='Stay' THEN item->>'id' ELSE item->>'stayId' END;
 END IF;
 INSERT INTO hissanest.audit_event(actor,source,operation,stay,entity,before_data,after_data)
 VALUES(who,source_name,action_name,nest,TG_TABLE_NAME,before_row,after_row);
 RETURN NULL;
END $$;
DO $$
DECLARE tbl text;
BEGIN
 FOREACH tbl IN ARRAY ARRAY['Stay','StayMember','MembershipPeriod','Invite','AvailabilityDay','StayMonth','Expense','ExpenseShare','Statement','PaymentInstruction','Settlement','Account'] LOOP
 EXECUTE format('CREATE OR REPLACE TRIGGER hn_audit AFTER INSERT OR UPDATE OR DELETE ON hissanest.%I FOR EACH ROW EXECUTE FUNCTION hissanest.audit_write()',tbl);
 END LOOP;
END $$;
