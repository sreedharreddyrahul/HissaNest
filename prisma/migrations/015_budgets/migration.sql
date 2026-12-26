-- A null member is the shared Nest budget. A null limit explicitly disables it.
CREATE TABLE IF NOT EXISTS hissanest."Budget" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "stayId" uuid NOT NULL REFERENCES hissanest."Stay",
  "memberId" uuid,
  month date NOT NULL CHECK (extract(day from month) = 1),
  recurring boolean NOT NULL,
  "limitPaise" bigint CHECK ("limitPaise" BETWEEN 1 AND 1000000000000),
  FOREIGN KEY ("stayId","memberId") REFERENCES hissanest."StayMember" ("stayId",id),
  UNIQUE NULLS NOT DISTINCT ("stayId","memberId",month,recurring)
);
CREATE OR REPLACE TRIGGER hn_audit AFTER INSERT OR UPDATE OR DELETE ON hissanest."Budget"
FOR EACH ROW EXECUTE FUNCTION hissanest.audit_write();
