import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("main is the sole formal release branch for Worker, R2 session checks, and Android publishing", () => {
  const cloudflare = read("../.github/workflows/cloudflare-canary.yml");
  assert.match(cloudflare, /branches:\s*\n\s*- main/);
  assert.match(cloudflare, /GITHUB_REF_NAME\}" = "main"/);
  assert.match(cloudflare, /EXPECTED_MAIN_SHA/);
  assert.doesNotMatch(cloudflare, /release\/lifespace-r01-r2-client-20261118/);

  const ownerChecks = read("../.github/workflows/r2-owner-session-cookie-checks.yml");
  assert.match(ownerChecks, /branches:\s*\n\s*- main/);
  assert.doesNotMatch(ownerChecks, /release\/lifespace-r01-r2-client-20261118/);

  const android = read("../.github/workflows/android-apk.yml");
  assert.match(android, /refs\/heads\/main/);
  assert.doesNotMatch(android, /refs\/heads\/release\/lifespace-r01-r2-client-20261118/);
  assert.match(android, /inputs\.single_runtime_acceptance != true/);
});

test("the master rules and handoff record identify main as the single long-term line", () => {
  assert.match(read("../AGENTS.md"), /main 正式发布线与并行开发/);
  assert.match(read("../AGENTS.md"), /`main` 是 LifeSpace 唯一长期主线/);
  assert.match(read("../docs/current-status.md"), /唯一主线切换记录（2026-11-29）/);
  assert.match(read("../docs/current-status.md"), /d90c295ae39e279b1c707b7a35211cfff4351d6d/);
});
