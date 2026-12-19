CREATE TABLE IF NOT EXISTS hissanest."Settlement" (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "stayId" uuid NOT NULL, month date NOT NULL, "debtorId" uuid NOT NULL, "creditorId" uuid NOT NULL,
 "appliedPaise" bigint NOT NULL CHECK ("appliedPaise">0),
 surplus bigint NOT NULL DEFAULT 0 CHECK (surplus>=0),
 remaining bigint NOT NULL DEFAULT 0 CHECK (remaining BETWEEN 0 AND surplus),
 origin date CHECK (origin IS NULL OR (origin<month AND surplus=0)),
 expenses uuid[] NOT NULL DEFAULT '{}',
 at timestamp(3) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
 FOREIGN KEY ("stayId",month,"debtorId","creditorId")
 REFERENCES hissanest."PaymentInstruction" ("stayId",month,"debtorId","creditorId")
);
CREATE INDEX IF NOT EXISTS settlement_instruction ON hissanest."Settlement" ("stayId",month,"debtorId","creditorId");

INSERT INTO hissanest."Settlement" ("stayId",month,"debtorId","creditorId","appliedPaise",at)
SELECT i."stayId",i.month,i."debtorId",i."creditorId",i."amountPaise",s."settledAt"
FROM hissanest."PaymentInstruction" i JOIN hissanest."Statement" s USING ("stayId",month)
WHERE s."memberId"=i."debtorId" AND s."settledAt" IS NOT NULL
AND NOT EXISTS (SELECT FROM hissanest."Settlement" p WHERE
 (p."stayId",p.month,p."debtorId",p."creditorId")=(i."stayId",i.month,i."debtorId",i."creditorId"));

CREATE OR REPLACE VIEW hissanest."SettlementBalance" AS
SELECT i.*, i."amountPaise"-coalesce(sum(p."appliedPaise"),0) AS pending, max(p.at) AS latest
FROM hissanest."PaymentInstruction" i LEFT JOIN hissanest."Settlement" p
USING ("stayId",month,"debtorId","creditorId")
GROUP BY i."stayId",i.month,i."debtorId",i."creditorId";
