INSERT INTO hissanest."Merchant" (id,name,aliases,"iconKey","suggestedKind","sortOrder") VALUES
 ('water','Water','{water bill}','plumber','WATER',52),
 ('piped-gas','Piped gas','{gas,gail}','gas','PIPED_GAS',53),
 ('custom-bill','Custom bill','{recurring}','bill','CUSTOM_BILL',54),
 ('electricity','Electricity','{power}','electrician','ELECTRICITY',55),
 ('wifi','Wi-Fi','{internet}','wifi','WIFI',56)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS hissanest."RecurringBill" (
 "stayId" uuid NOT NULL REFERENCES hissanest."Stay"(id), id uuid NOT NULL,
 profile jsonb NOT NULL, version int NOT NULL DEFAULT 1, archived boolean NOT NULL DEFAULT false,
 PRIMARY KEY ("stayId",id)
);
CREATE TABLE IF NOT EXISTS hissanest."BillOccurrence" (
 "stayId" uuid NOT NULL, bill uuid NOT NULL, period date NOT NULL, profile jsonb NOT NULL,
 due date NOT NULL, amount int CHECK(amount>0), number text NOT NULL DEFAULT '', issued date,
 version int NOT NULL DEFAULT 1,
 PRIMARY KEY ("stayId",bill,period),
 FOREIGN KEY ("stayId",bill) REFERENCES hissanest."RecurringBill"
);
CREATE UNIQUE INDEX IF NOT EXISTS invoice_number ON hissanest."BillOccurrence" ("stayId",bill,lower(number)) WHERE number<>'';
CREATE TABLE IF NOT EXISTS hissanest."BillPayment" (
 "stayId" uuid NOT NULL, bill uuid NOT NULL, period date NOT NULL, month date NOT NULL, expense uuid NOT NULL,
 PRIMARY KEY ("stayId",bill,period), UNIQUE ("stayId",month,expense),
 FOREIGN KEY ("stayId",bill,period) REFERENCES hissanest."BillOccurrence",
 FOREIGN KEY ("stayId",month,expense) REFERENCES hissanest."Expense" ON DELETE CASCADE
);
DO $$ DECLARE tbl text;
BEGIN
 FOREACH tbl IN ARRAY ARRAY['RecurringBill','BillOccurrence','BillPayment'] LOOP
 EXECUTE format('ALTER TABLE hissanest.%I ENABLE ROW LEVEL SECURITY',tbl);
 EXECUTE format('CREATE OR REPLACE TRIGGER hn_bill_audit AFTER INSERT OR UPDATE OR DELETE ON hissanest.%I FOR EACH ROW EXECUTE FUNCTION hissanest.audit_staff()',tbl);
 END LOOP;
END $$;
