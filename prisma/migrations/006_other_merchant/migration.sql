INSERT INTO hissanest."Merchant" (id, name, aliases, "iconKey", "suggestedKind", "sortOrder")
VALUES ('other', 'Other', '{others,miscellaneous,unlisted}', 'other', 'OTHER', 39)
ON CONFLICT (id) DO NOTHING;
