-- Commit the new enum value before using it.
INSERT INTO hissanest."Merchant" (id,name,aliases,"iconKey","suggestedKind","sortOrder")
VALUES ('staff-salary','Staff salary','{staff,wages,salary}','cleaning','STAFF_SALARY',51)
ON CONFLICT (id) DO NOTHING;
