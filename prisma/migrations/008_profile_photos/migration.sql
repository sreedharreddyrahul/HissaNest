ALTER TABLE hissanest."Account"
  ADD COLUMN IF NOT EXISTS "profilePhoto" bytea
  CHECK (octet_length("profilePhoto") BETWEEN 1 AND 24576);
