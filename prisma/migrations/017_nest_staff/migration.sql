ALTER TYPE hissanest."ExpenseKind" ADD VALUE IF NOT EXISTS 'STAFF_SALARY';

CREATE TABLE IF NOT EXISTS hissanest."NestStaff" (
 "stayId" uuid NOT NULL REFERENCES hissanest."Stay",
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 profile jsonb NOT NULL, photo bytea,
 start_date date NOT NULL, end_date date CHECK(end_date >= start_date),
 version int NOT NULL DEFAULT 1,
 PRIMARY KEY ("stayId",id)
);
CREATE TABLE IF NOT EXISTS hissanest."StaffSalary" (
 "stayId" uuid NOT NULL, staff uuid NOT NULL, month date NOT NULL CHECK(extract(day from month)=1),
 amount int NOT NULL CHECK(amount BETWEEN 1 AND 100000000),
 adjustment boolean NOT NULL DEFAULT false,
 PRIMARY KEY ("stayId",staff,month,adjustment),
 FOREIGN KEY ("stayId",staff) REFERENCES hissanest."NestStaff"
);
CREATE TABLE IF NOT EXISTS hissanest."StaffAttendance" (
 "stayId" uuid NOT NULL, staff uuid NOT NULL, day date NOT NULL,
 status text NOT NULL CHECK(status IN ('Present','Leave','Absent','Weekly off')),
 PRIMARY KEY ("stayId",staff,day),
 FOREIGN KEY ("stayId",staff) REFERENCES hissanest."NestStaff"
);
-- The expense owns amount, payer and payment date. Never duplicate these totals.
CREATE TABLE IF NOT EXISTS hissanest."StaffPayment" (
 "stayId" uuid NOT NULL, staff uuid NOT NULL, period date NOT NULL CHECK(extract(day from period)=1),
 month date NOT NULL, expense uuid NOT NULL, method text NOT NULL,
 PRIMARY KEY ("stayId",month,expense),
 FOREIGN KEY ("stayId",staff) REFERENCES hissanest."NestStaff",
 FOREIGN KEY ("stayId",month,expense) REFERENCES hissanest."Expense" ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS staff_period ON hissanest."StaffPayment" ("stayId",staff,period);
CREATE OR REPLACE FUNCTION hissanest.audit_staff() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO hissanest.audit_event(actor,source,operation,stay,entity)
 VALUES(nullif(current_setting('hn.actor',true),'')::uuid,coalesce(nullif(current_setting('hn.source',true),''),'Database'),
 TG_OP,coalesce(NEW."stayId",OLD."stayId"),TG_TABLE_NAME);
 RETURN NULL;
END $$;
DO $$ DECLARE tbl text;
BEGIN
 FOREACH tbl IN ARRAY ARRAY['NestStaff','StaffSalary','StaffAttendance','StaffPayment'] LOOP
 EXECUTE format('CREATE OR REPLACE TRIGGER hn_staff_audit AFTER INSERT OR UPDATE OR DELETE ON hissanest.%I FOR EACH ROW EXECUTE FUNCTION hissanest.audit_staff()',tbl);
 END LOOP;
END $$;
