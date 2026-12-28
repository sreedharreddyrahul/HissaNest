CREATE TABLE IF NOT EXISTS hissanest."EmergencyContact" (
  "stayId" uuid NOT NULL,
  "memberId" uuid NOT NULL,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  relationship text NOT NULL CHECK (length(trim(relationship)) BETWEEN 1 AND 40),
  phone text NOT NULL CHECK (phone ~ '^[+][1-9][0-9]{7,14}$'),
  "updatedBy" uuid NOT NULL REFERENCES hissanest."Account"(id),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("stayId","memberId"),
  FOREIGN KEY ("stayId","memberId") REFERENCES hissanest."StayMember" ("stayId",id) ON DELETE CASCADE
);

-- Never pass third-party contact details through the full-row audit trigger.
CREATE OR REPLACE FUNCTION hissanest.audit_contact() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO hissanest.audit_event(actor,source,operation,stay,entity)
  VALUES (nullif(current_setting('hn.actor',true),'')::uuid,
          coalesce(nullif(current_setting('hn.source',true),''),'Database'),
          TG_OP,coalesce(NEW."stayId",OLD."stayId"),'EmergencyContact');
  RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER hn_contact_audit AFTER INSERT OR UPDATE OR DELETE
ON hissanest."EmergencyContact" FOR EACH ROW EXECUTE FUNCTION hissanest.audit_contact();
