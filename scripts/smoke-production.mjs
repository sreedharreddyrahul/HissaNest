import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

const origin = "https://hissanest.vercel.app";

async function request(path, status, action) {
  const response = await fetch(origin + path, {
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    ...(action && {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        "x-hissanest": "1",
      },
      body: JSON.stringify({ action }),
    }),
  });
  assert.equal(
    response.status,
    status,
    `${action || path} returned ${response.status}`,
  );
  return response;
}

async function checkSite() {
  const home = await request("/", 200);
  const expected = await readFile(
    new URL("../public/index.html", import.meta.url),
    "utf8",
  );
  assert.ok((await home.text()) === expected, "Unexpected production homepage");
  for (const [file, type] of [
    ["app.js", "javascript"],
    ["app.css", "text/css"],
  ]) {
    const asset = await request("/" + file, 200);
    assert.ok(
      asset.headers.get("content-type")?.includes(type),
      `Invalid ${file} type`,
    );
    assert.ok((await asset.arrayBuffer()).byteLength > 0, `Empty ${file}`);
  }
  const options = await request("/api/stay", 200, "authOptions");
  assert.equal(
    (await options.json()).google,
    true,
    "Google sign-in unavailable",
  );
  const list = await request("/api/stay", 401, "list");
  assert.equal(
    (await list.json()).error,
    401,
    "Unexpected signed-out response",
  );
}

for (let attempt = 1; attempt <= 3; attempt++) {
  try {
    await checkSite();
    console.log(
      "Production homepage, assets and signed-out API checks passed.",
    );
    break;
  } catch (error) {
    if (attempt === 3) throw error;
    console.warn("Production check failed. Retrying in five seconds.");
    await delay(5000);
  }
}
