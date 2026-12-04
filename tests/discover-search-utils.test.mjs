import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { buildSync } from "esbuild";

const source = fileURLToPath(new URL("../lib/discover-search-utils.ts", import.meta.url));
const output = buildSync({
  entryPoints: [source],
  bundle: true,
  platform: "node",
  format: "cjs",
  write: false,
});
const loaded = { exports: {} };
new Function("module", "exports", output.outputFiles[0].text)(loaded, loaded.exports);
const { getOtherSameTagMatchCount } = loaded.exports;

const archiveDetail = readFileSync(new URL("../app/archive/[id]/page.tsx", import.meta.url), "utf8");
const recordCard = readFileSync(new URL("../components/archive-detail/ArchiveRecordCard.tsx", import.meta.url), "utf8");
const searchPage = readFileSync(new URL("../app/discover/search/page.tsx", import.meta.url), "utf8");

test("same-guide same-tag links require at least one other matching public record", () => {
  assert.equal(getOtherSameTagMatchCount(0, false), 0);
  assert.equal(getOtherSameTagMatchCount(1, true), 0);
  assert.equal(getOtherSameTagMatchCount(2, true), 1);
  assert.equal(getOtherSameTagMatchCount(1, false), 1);
  assert.equal(getOtherSameTagMatchCount(Number.NaN, true), 0);
});

test("record tag entry uses the existing guide-name/species plus tag search and remains hidden without matches", () => {
  assert.match(archiveDetail, /currentRecordIsIncluded = activeArchive\.is_public && item\.visibility === "public"/);
  assert.match(archiveDetail, /getOtherSameTagMatchCount\(getSameTagCount\(tag\), currentRecordIsIncluded\)/);
  assert.match(archiveDetail, /count > 0 \? getSameTagSearchHref\(tag, item\.id\) : ""/);
  assert.match(archiveDetail, /type=records&tag=\$\{encodedTag\}&species=/);
  assert.match(archiveDetail, /type=records&tag=\$\{encodedTag\}&name=/);
  assert.match(recordCard, /!isLocalMode && sameTagLinks\.length > 0/);
  assert.match(searchPage, /const search = initialSearch \?\? window\.location\.search/);
  assert.match(searchPage, /parseSearchFiltersFromUrl\(search\)/);
  assert.match(searchPage, /fetchDiscoverSearchResults\(nextFilters\)/);
});
