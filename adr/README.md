# Architecture decision records

| ID | Decision | Status |
| --- | --- | --- |
| 0 | [Contract-first, test-first development](adr_000_engineering_standards.md) | Accepted |
| 1 | [Passwordless onboarding and Nest invitations](adr_001_authentication_and_onboarding.md) | Partially superseded by ADR 2 |
| 2 | [Google-only sign-in](adr_002_google_only.md) | Accepted |
| 3 | [GitHub Actions and production delivery](adr_003_delivery.md) | Accepted |
| 4 | [HissaNest MCP servers on Vercel](adr_004_mcp.md) | Proposed |
| 5 | [Merchant tags and monthly expense views](adr_005_merchants.md) | Proposed |
| 6 | [Monthly partial payments](adr_006_settlements.md) | Proposed |
| 7 | [Private account photos](adr_007_profile_photos.md) | Proposed |
| 8 | [Entertainment and subscription merchants](adr_008_entertainment.md) | Proposed |
| 9 | [Nest and personal spending projections](adr_009_projection_scope.md) | Proposed |
| 10 | [Ask Nest](adr_010_nest_chat.md) | Implemented |
| 11 | [Connected apps, reviewed actions and Nest history](adr_011_connections_and_history.md) | Proposed |
| 12 | [Monthly Nest and personal budgets](adr_012_monthly_budgets.md) | Proposed |
| 13 | [Audit retention](adr_013_audit_retention.md) | Proposed |
| 14 | [Emergency contacts](adr_014_emergency_contacts.md) | Accepted |
| 15 | [Nest Staff and salary accounting](adr_015_nest_staff.md) | Accepted |
| 16 | [Shared Nest alerts](adr_016_nest_alerts.md) | Accepted for dev |
| 17 | [Recurring bills](adr_017_recurring_bills.md) | Accepted for dev |
| 18 | [Recurring bill conflicts](adr_018_bill_conflicts.md) | Accepted for dev |
| 19 | [Resident MCP](adr_019_resident_mcp.md) | Accepted for dev |
| 20 | [Custom splits](adr_020_custom_splits.md) | Accepted for dev |
| 21 | [Direct and simplified settlement views](adr_021_direct_settlements.md) | Superseded by 022 |
| 22 | [One settlement view per Nest](adr_022_settlement_display.md) | Superseded by 023 |
| 23 | [Rolling settlements](adr_023_rolling_settlements.md) | Accepted for dev |
| 24 | [Runtime safeguards](adr_024_runtime_hardening.md) | Accepted for dev |

## Adding a feature decision

1. Copy [the template](template.md) to `adr_<three-digit ID>_<short_name>.md`. The next record is 025. Never reuse an ID.
2. Add a row above with status **Proposed**. Link the record from the change that implements it.
3. On agreement, record the date and mark it **Accepted** here and in the file. Keep rejected proposals with their rationale.
4. When an accepted decision changes, write a new record. Mark the old one **Superseded** and link both directions. Preserve its original reasoning.
