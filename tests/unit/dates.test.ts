import assert from "node:assert/strict";
import test from "node:test";
import { displayDate, parseDate, indiaDate } from "../../src/shared/dates.ts";
test("DD/MM/YYYY preserves leading zeros and the supported century", () => {
  for (const [iso, formatted] of [
    ["2000-01-01", "01/01/2000"],
    ["2026-12-19", "19/12/2026"],
    ["2028-02-29", "29/02/2028"],
    ["2099-12-31", "31/12/2099"],
  ]) {
    assert.equal(displayDate(iso), formatted);
    assert.equal(parseDate(formatted), iso);
  }
});
test("DD/MM/YYYY rejects impossible or incomplete input", () => {
  for (const value of [
    "",
    "191226",
    "1/1/2026",
    "31/12/1999",
    "01/01/2100",
    "00/01/2026",
    "01/13/2026",
    "29/02/2026",
    "31/04/2026",
    "2026-12-19",
    "19/12/26",
    "0101267",
  ])
    assert.equal(parseDate(value), null);
});
test("timestamps use the Indian calendar day", () => {
  assert.equal(displayDate(indiaDate("2026-12-31T18:30:00Z")), "01/01/2027");
});
