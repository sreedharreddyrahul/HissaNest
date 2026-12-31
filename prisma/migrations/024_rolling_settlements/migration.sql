ALTER TABLE hissanest."Stay" ADD COLUMN IF NOT EXISTS "settlementDay" integer CHECK ("settlementDay" BETWEEN 1 AND 31);
ALTER TABLE hissanest."StayMonth"
 ADD COLUMN IF NOT EXISTS "openedOn" date,
 ADD COLUMN IF NOT EXISTS "directMethod" boolean;

-- Keep receipt-backed instructions. Their total is receipts plus the new residual.
CREATE OR REPLACE FUNCTION hissanest.rebuild_settlements(n uuid, m date) RETURNS void
LANGUAGE plpgsql SET search_path=hissanest,pg_temp AS $$
DECLARE direct boolean; target jsonb := '[]';
BEGIN
 SELECT coalesce(l."directMethod",s."showDirectBalances") INTO direct
 FROM "StayMonth" l JOIN "Stay" s ON s.id=l."stayId"
 WHERE l."stayId"=n AND l.month=m AND l.status='OPEN';
 IF NOT FOUND THEN RETURN; END IF;

 -- Shares create liabilities. Receipts and consumed credits cancel them.
 WITH flows AS (
   SELECT x."memberId" a,e."payerId" b,x."amountPaise" v
   FROM "ExpenseShare" x JOIN "Expense" e ON (e."stayId",e.month,e.id)=(x."stayId",x.month,x."expenseId")
   WHERE x."stayId"=n AND x.month=m AND e."approvedAt" IS NOT NULL AND x."memberId"<>e."payerId"
   UNION ALL SELECT "creditorId","debtorId","appliedPaise" FROM "Settlement" WHERE "stayId"=n AND month=m
 ), pairs AS (
   SELECT least(a,b) a1,greatest(a,b) b1,sum(CASE WHEN a<b THEN v ELSE -v END) v
   FROM flows WHERE direct GROUP BY 1,2
 ), net AS (
   SELECT person,sum(delta) v FROM flows CROSS JOIN LATERAL (VALUES(a,-v),(b,v)) sides(person,delta)
   WHERE NOT direct GROUP BY person
 ), ranges AS (
   -- Overlap cumulative payer and receiver intervals in the same order as plan().
   SELECT person,v,sum(abs(v)) OVER (PARTITION BY sign(v) ORDER BY abs(v) DESC,person) hi
   FROM net WHERE v<>0
 ), dues AS (
   SELECT CASE WHEN v>0 THEN a1 ELSE b1 END a,CASE WHEN v>0 THEN b1 ELSE a1 END b,abs(v) v FROM pairs WHERE v<>0
   UNION ALL
   SELECT d.person,c.person,least(d.hi,c.hi)-greatest(d.hi+d.v,c.hi-c.v)
   FROM ranges d JOIN ranges c ON d.v<0 AND c.v>0 AND d.hi>c.hi-c.v AND c.hi>d.hi+d.v
 ), totals AS (
   SELECT a,b,v FROM dues UNION ALL SELECT "debtorId","creditorId","appliedPaise" FROM "Settlement" WHERE "stayId"=n AND month=m
 )
 SELECT coalesce(jsonb_agg(t),'[]') INTO target FROM (SELECT a,b,sum(v)::bigint amount FROM totals GROUP BY a,b) t;

 -- A former Nestmate could leave with zero net balance under Simplified.
 -- Preserve that method if switching would re-introduce the departed person.
 IF direct AND EXISTS (
   SELECT FROM jsonb_to_recordset(target) t(a uuid,b uuid)
   JOIN "StayMember" u ON u."stayId"=n AND u.id IN (t.a,t.b)
   WHERE u."accountId" IS NULL AND NOT EXISTS (
     SELECT FROM "MembershipPeriod" p WHERE p."stayId"=n AND p."memberId"=u.id AND p."endsOn" IS NULL
   )
 ) THEN
   UPDATE "StayMonth" SET "directMethod"=false WHERE "stayId"=n AND month=m AND "directMethod" IS NULL;
   IF FOUND THEN
     PERFORM hissanest.rebuild_settlements(n,m);
     RETURN;
   END IF;
 END IF;

 INSERT INTO "Statement" ("stayId",month,"memberId","netPaise","settledAt")
 SELECT n,m,person,sum(delta),NULL::timestamp FROM (
   SELECT person,delta FROM jsonb_to_recordset(target) t(a uuid,b uuid,amount bigint)
   CROSS JOIN LATERAL (VALUES(a,-amount),(b,amount)) sides(person,delta)
   UNION ALL SELECT "memberId",0 FROM "Statement" WHERE "stayId"=n AND month=m
 ) entries GROUP BY person
 ON CONFLICT ("stayId",month,"memberId") DO UPDATE SET "netPaise"=excluded."netPaise","settledAt"=NULL
 WHERE "Statement"."netPaise"<>excluded."netPaise" OR "Statement"."settledAt" IS NOT NULL;
 DELETE FROM "PaymentInstruction" i WHERE i."stayId"=n AND i.month=m AND NOT EXISTS
 (SELECT FROM jsonb_to_recordset(target) t(a uuid,b uuid) WHERE a=i."debtorId" AND b=i."creditorId");
 INSERT INTO "PaymentInstruction" SELECT n,m,a,b,amount FROM jsonb_to_recordset(target) t(a uuid,b uuid,amount bigint)
 ON CONFLICT ("stayId",month,"debtorId","creditorId") DO UPDATE SET "amountPaise"=excluded."amountPaise" WHERE "PaymentInstruction"."amountPaise"<>excluded."amountPaise";
END $$;

-- A legacy surplus is spendable once, only in later months with the same pair.
CREATE OR REPLACE FUNCTION hissanest.allocate_existing_credit(n uuid) RETURNS void
LANGUAGE plpgsql SET search_path=hissanest,pg_temp AS $$
DECLARE credit record; target record; used bigint; available bigint;
BEGIN
 FOR credit IN SELECT * FROM "Settlement" WHERE "stayId"=n AND remaining>0 ORDER BY month,at,id FOR UPDATE LOOP
   available:=credit.remaining;
   FOR target IN SELECT b.month,b.pending FROM "SettlementBalance" b JOIN "StayMonth" l USING ("stayId",month)
      WHERE b."stayId"=n AND l.status='OPEN' AND b.month>credit.month AND b.pending>0
      AND b."debtorId"=credit."debtorId" AND b."creditorId"=credit."creditorId" ORDER BY b.month LOOP
     used:=least(available,target.pending);
     INSERT INTO "Settlement" ("stayId",month,"debtorId","creditorId","appliedPaise",origin)
       VALUES(n,target.month,credit."debtorId",credit."creditorId",used,credit.month);
     UPDATE "StayMonth" l SET revision=revision+1,"directMethod"=coalesce(l."directMethod",s."showDirectBalances")
       FROM "Stay" s WHERE l."stayId"=n AND s.id=n AND l.month=target.month;
     available:=available-used;
     EXIT WHEN available=0;
   END LOOP;
   IF available<>credit.remaining THEN UPDATE "Settlement" SET remaining=available WHERE id=credit.id; END IF;
 END LOOP;
END $$;

-- Project pre-existing editable months once. Historical finalized instructions are untouched.
DO $$
DECLARE l record;
BEGIN
 FOR l IN SELECT "stayId",month FROM hissanest."StayMonth" WHERE status='OPEN' LOOP
   PERFORM hissanest.rebuild_settlements(l."stayId",l.month);
 END LOOP;
 FOR l IN SELECT DISTINCT "stayId" FROM hissanest."Settlement" WHERE remaining>0 LOOP
   PERFORM hissanest.allocate_existing_credit(l."stayId");
 END LOOP;
END $$;
