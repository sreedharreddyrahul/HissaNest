import assert from "node:assert/strict";
import test from "node:test";
import { invitationCode, invitationURL } from "../../src/client/invitations.ts";
test("links keep the invitation in the fragment and accept legacy codes only from the right origin", () => {
  const origin = "https://example.test",
    code = "a".repeat(43);
  const link = invitationURL(origin, code);
  assert.equal(link, origin + "/#join=" + code);
  assert.equal(invitationCode(origin, link), code);
  assert.equal(invitationCode(origin, " " + code), code);
  for (const bad of [
    link + "!",
    link.replace("example", "other"),
    "bad",
    origin + "/?join=" + code,
  ])
    assert.throws(() => invitationCode(origin, bad));
});
