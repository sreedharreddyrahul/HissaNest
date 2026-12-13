import test from "node:test";
import assert from "node:assert/strict";
import { propose, markPaid } from "../../docs/proposals/rules.ts";
test("Every combination of three residents on a single day", () => {
  const states = ["OH", "OA", "O?", "MH", "MA", "M?", "--"];
  for (const a of states)
    for (const b of states)
      for (const c of states) {
        const people = [a, b, c].map(([role, days], i) => ({
          id: String(i),
          role,
          days,
        }));
        for (const rule of [
          "OWNERS_EQUAL",
          "PRESENT_ON_DATE",
          "PERSON_DAYS",
        ] as const) {
          const owners = rule === "OWNERS_EQUAL";
          const eligible = people.filter((p) =>
            owners ? p.role === "O" : p.days === "H",
          );
          const shares = propose(people, rule, 10001);
          if (
            !eligible.length ||
            (!owners && people.some((p) => p.days === "?"))
          )
            assert.equal(shares, null);
          else {
            assert.deepEqual(
              Object.keys(shares!),
              eligible.map((p) => p.id),
            );
            assert.equal(
              Object.values(shares!).reduce((a, b) => a + b),
              10001,
            );
            assert.deepEqual(
              shares,
              propose([...people].reverse(), rule, 10001),
            );
          }
        }
      }
});
test("All month lengths, every join and exit date, absent owners and split trips", () => {
  for (const n of [28, 29, 30, 31]) {
    const owner = { id: "A", role: "O".repeat(n), days: "A".repeat(n) };
    for (let i = 0; i < n; i++)
      for (let j = i; j < n; j++) {
        const active = j - i + 1;
        const span = (x: string) =>
          "-".repeat(i) + x.repeat(active) + "-".repeat(n - j - 1);
        const guest = { id: "B", role: span("M"), days: span("H") };
        assert.deepEqual(propose([owner, guest], "OWNERS_EQUAL", 500), {
          A: 500,
        });
        assert.deepEqual(
          propose([owner, { ...guest, role: span("O") }], "OWNERS_EQUAL", 500),
          active === n ? { A: 250, B: 250 } : null,
        );
        assert.deepEqual(propose([owner, guest], "PERSON_DAYS", 500), {
          B: 500,
        });
      }
  }
  const p = [
    { id: "A", role: "OOOOO", days: "HAHAH" },
    { id: "B", role: "MMMMM", days: "HHHHH" },
  ];
  assert.deepEqual(propose(p, "PERSON_DAYS", 801), { A: 300, B: 501 });
  assert.equal(propose(p, "MANUAL", 801), null);
  assert.throws(() =>
    propose([{ id: "A", role: "-", days: "H" }], "PERSON_DAYS", 100),
  );
});
test("Only a finalized debtor can flag their own month once", () => {
  for (const net of [-1, 0, 1])
    for (const actor of ["A", "B"])
      for (const closed of [true, false]) {
        const row = { member: "A", net, settledAt: null };
        const run = () => markPaid(row, actor, closed, "first");
        if (net < 0 && actor === "A" && closed)
          assert.equal(
            markPaid(run(), actor, closed, "second").settledAt,
            "first",
          );
        else assert.throws(run);
      }
});
