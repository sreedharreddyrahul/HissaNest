ALTER TABLE hissanest."NestStaff" ADD COLUMN IF NOT EXISTS "alertsFrom" date NOT NULL
 DEFAULT date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date;

CREATE TABLE IF NOT EXISTS hissanest."NestAlert" (
 "stayId" uuid NOT NULL REFERENCES hissanest."Stay"(id) ON DELETE CASCADE,
 kind text NOT NULL,
 reference uuid NOT NULL,
 period date NOT NULL,
 due date NOT NULL,
 "createdAt" timestamptz NOT NULL DEFAULT now(),
 "updatedAt" timestamptz NOT NULL DEFAULT now(),
 "resolvedAt" timestamptz,
 PRIMARY KEY ("stayId",kind,reference,period)
);
ALTER TABLE hissanest."NestAlert" ENABLE ROW LEVEL SECURITY;
