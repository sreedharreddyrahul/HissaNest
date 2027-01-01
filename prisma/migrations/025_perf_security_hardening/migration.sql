-- Strictly additive security and performance hardening (no enum changes).
-- Safe to run repeatedly and on app-only databases without MCP tables.

DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'Account',
    'Stay',
    'StayMember',
    'MembershipPeriod',
    'AvailabilityDay',
    'StayMonth',
    'Expense',
    'ExpenseShare',
    'Statement',
    'PaymentInstruction',
    'Passkey',
    'Session',
    'Challenge',
    'Invite',
    'Throttle',
    'Merchant',
    'Settlement',
    'audit_event',
    'Budget',
    'EmergencyContact',
    'NestStaff',
    'StaffSalary',
    'StaffAttendance',
    'StaffPayment',
    'mcp_grant',
    'mcp_ticket',
    'mcp_change',
    'mcp_client',
    'mcp_spent'
  ] LOOP
    IF to_regclass(format('hissanest.%I', tbl)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE hissanest.%I ENABLE ROW LEVEL SECURITY', tbl);
    END IF;
  END LOOP;
END $$;

ALTER VIEW hissanest."SettlementBalance" SET (security_invoker = true);

CREATE INDEX IF NOT EXISTS audit_happened ON hissanest.audit_event (happened);
CREATE INDEX IF NOT EXISTS session_expires ON hissanest."Session" (expires);
CREATE INDEX IF NOT EXISTS challenge_expires ON hissanest."Challenge" (expires);
CREATE INDEX IF NOT EXISTS throttle_expires ON hissanest."Throttle" (expires);
CREATE INDEX IF NOT EXISTS invite_expires ON hissanest."Invite" (expires);
CREATE INDEX IF NOT EXISTS stay_member_account ON hissanest."StayMember" ("accountId");
CREATE INDEX IF NOT EXISTS settlement_remaining ON hissanest."Settlement" ("stayId", month, at, id) WHERE remaining > 0;

DO $$
BEGIN
  IF to_regclass('hissanest.mcp_grant') IS NOT NULL THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS mcp_grant_account ON hissanest.mcp_grant (account)';
  END IF;
  IF to_regclass('hissanest.mcp_spent') IS NOT NULL THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS mcp_spent_grant ON hissanest.mcp_spent (grant_id)';
  END IF;
END $$;

DO $$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['audit_write', 'audit_grant', 'audit_contact', 'audit_staff'] LOOP
    IF to_regprocedure(format('hissanest.%I()', fn)) IS NOT NULL THEN
      EXECUTE format('ALTER FUNCTION hissanest.%I() SET search_path = hissanest, pg_temp', fn);
    END IF;
  END LOOP;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'hissanest' AND t.relname = 'NestStaff' AND c.conname = 'nest_staff_photo_size'
  ) THEN
    ALTER TABLE hissanest."NestStaff"
      ADD CONSTRAINT nest_staff_photo_size
      CHECK (photo IS NULL OR octet_length(photo) BETWEEN 1 AND 24576) NOT VALID;
  END IF;
END $$;
