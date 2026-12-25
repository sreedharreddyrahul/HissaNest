import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const css = readFileSync("public/app.css", "utf8");
const html = readFileSync("public/index.html", "utf8");
assert.match(html, /href="\/app\.css"/);
assert.doesNotMatch(css, /@(apply|source|theme|import)\b/);

// Check the built artifact. An empty Tailwind source scan can still compile.
for (const marker of [
  "--color-brand:",
  ".bg-brand{",
  ".rounded-card{",
  "desktop\\:grid-cols-",
  "prefers-reduced-motion",
]) {
  assert.ok(css.includes(marker), `Missing compiled style: ${marker}`);
}
const font = css.match(/url\(["']?(?:\.\/)?([\w-]+\.woff2)/)?.[1];
assert.ok(font && existsSync("public/" + font), "Missing local font asset");
for (const ext of ["css", "js"]) {
  const bundle = readFileSync("public/app." + ext);
  console.log(
    `app.${ext} · ${bundle.length} bytes · ${gzipSync(bundle).length} bytes gzip`,
  );
}
