-- Preserve common-bill eligibility. The former MEMBER was selected-expenses only.
-- The admin flag is independent so handoffs never change a resident's splits.
DO $$
BEGIN
  IF 'OWNER' = ANY(enum_range(NULL::hissanest."Responsibility")::text[]) THEN
    ALTER TYPE hissanest."Responsibility" RENAME VALUE 'MEMBER' TO 'GUEST';
    ALTER TYPE hissanest."Responsibility" RENAME VALUE 'OWNER' TO 'MEMBER';
  END IF;
  IF EXISTS (
    SELECT s.id FROM hissanest."Stay" s
    LEFT JOIN hissanest."StayMember" m ON m."stayId"=s.id AND m."isAdmin"
    GROUP BY s.id HAVING count(m."accountId") <> 1
  ) THEN
    RAISE EXCEPTION 'Each Nest must have a linked admin before migration';
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS one_nest_admin ON hissanest."StayMember" ("stayId") WHERE "isAdmin";
