import { test } from "node:test";
import assert from "node:assert/strict";
import { localAsset } from "../../scripts/assets.ts";

test("preview serves the entry and split modules without exposing arbitrary files", () => {
  for (const file of [
    "app.js",
    "start.js",
    "chunk-ABC12XYZ.js",
    "chunk-X_4-R.js",
  ])
    assert.ok(localAsset.test(file));
  for (const file of [
    "../app.js",
    "chunk-../secret.js",
    "private.js",
    "chunk-X.js.map",
    "chunk-.js",
  ])
    assert.ok(!localAsset.test(file));
});
