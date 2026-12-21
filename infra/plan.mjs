import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Offline only. No credentials, remote state, or apply operation.
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const worker = read("wrangler.jsonc");
const builds = read("infra/workers-builds/workers-builds.json");
const { name, main, compatibility_date, ...settings } = worker;
assert.equal(name, "supermarket-flyers");
assert.equal(main, ".worker/index.mjs");
assert.ok(compatibility_date >= "2026-08-04");
assert.deepEqual(settings, {
  workers_dev: true,
  preview_urls: false,
  routes: [],
  observability: { enabled: false },
});
assert.equal(builds.enabled, false);
assert.equal(builds.repository, "ttokutake/supermarket-flyers");
assert.deepEqual(builds.expected.branch_includes, ["main"]);
assert.equal(builds.expected.build_command, "pnpm run build");
assert.equal(builds.expected.deploy_command, "npx wrangler deploy");
console.log(JSON.stringify({ offline: true, worker, builds }, null, 2));
