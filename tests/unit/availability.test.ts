import test from "node:test";
import assert from "node:assert/strict";
import { saveAvailability, RequestFailure } from "../../src/client/availability.ts";
test("Availability saves recover without replaying committed changes", async () => {
  const desired = "H".repeat(31);
  let writes = 0;
  const fail = () => {
    writes++;
    throw new RequestFailure(500, "db error");
  };
  const read = async () => ({
    revision: 0,
    days: "?".repeat(31),
    locked: false,
  });
  const saved = await saveAvailability(
    desired,
    0,
    async () => (writes === 0 ? fail() : { revision: ++writes - 1 }),
    read,
  );
  assert.equal(saved.revision, 1);
  assert.equal(writes, 2);
  writes = 0;
  assert.deepEqual(
    await saveAvailability(desired, 0, fail, async () => ({
      revision: 1,
      days: desired,
      locked: false,
    })),
    { revision: 1 },
  );
  assert.equal(writes, 1);
  writes = 0;
  await assert.rejects(
    saveAvailability(desired, 0, fail, async () => ({
      revision: 1,
      days: "A".repeat(31),
      locked: false,
    })),
    /another session/,
  );
  assert.equal(writes, 1);
  writes = 0;
  await assert.rejects(
    saveAvailability(desired, 0, fail, read),
    /still selected/,
  );
  assert.equal(writes, 2);
  await assert.rejects(
    saveAvailability(
      desired,
      0,
      async () => {
        throw new RequestFailure(403, "Denied");
      },
      read,
    ),
    /Denied/,
  );
});
