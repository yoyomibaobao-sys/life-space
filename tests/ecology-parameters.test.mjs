import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(new URL("../scripts/guide-full/ecology-parameters-20261228.sql", import.meta.url), "utf8");
const rows = JSON.parse(sql.split("$rows$")[1]);

test("ecology update targets only bilingual member parameters and filters", () => {
  assert.equal(rows.length, 74);
  assert.equal(new Set(rows.map(row => row.n)).size, 74);
  assert.match(sql, /g.category='insect_fish'.*g.source='preset'/);
  assert.match(sql, /into strict target/);
  assert.doesNotMatch(sql, /insert into public\.|delete from |alter table /i);
  assert.equal((sql.match(/update public\./g) || []).length, 1);
  assert.match(sql, /update public\.guide_entries set content=content-'parameters', content_en=content_en-'parameters'/);
  assert.match(sql, /params := overrides->lang->'parameters'/);
  assert.match(sql, /insert into private\.guide_member_filters\(guide_id, filters\)/);
  assert.match(sql, /on conflict \(guide_id\) do nothing/);
  for (const row of rows) {
    assert.equal(row.zh.length, row.en.length);
    for (const params of [row.zh, row.en]) {
      assert.ok(params.length && params.every(p => p.label && p.value));
      assert.equal(new Set(params.map(p => p.label)).size, params.length);
      if (params.some(p => p.value.includes("℃"))) assert.ok(row.url.startsWith("https://"));
    }
  }
});

test("numeric filters agree with water details and exclude mixed habitats", () => {
  for (const row of rows) {
    const { temperature_min_c: lo, temperature_max_c: hi } = row.filter;
    if (lo == null && hi == null) continue;
    assert.ok(lo >= 0 && lo < hi && hi <= 50);
    assert.ok(["fish_crustaceans", "aquatic_plants"].includes(row.slug));
    for (const params of [row.zh, row.en]) {
      assert.ok(params.some(p => p.value === lo + "–" + hi + "℃"));
    }
  }
  const get = name => rows.find(row => row.n === name);
  assert.equal(get("斗鱼").filter.temperature_min_c, 24);
  assert.equal(get("斗鱼").filter.temperature_max_c, 26);
  assert.equal(get("斗鱼").zh[1].value, "淡水");
  for (const name of ["海水鱼", "螃蟹", "原生鱼", "蜈蚣草"]) {
    assert.equal(get(name).filter.temperature_min_c, undefined);
  }
});

test("goldfish follow-up preserves routine care but corrects the cold-water reference", () => {
  const correction = readFileSync(new URL("../scripts/guide-full/goldfish-temperature-correction-20261228.sql", import.meta.url), "utf8");
  assert.match(correction, /g.name='金鱼'/);
  assert.match(correction, /"temperature_min_c":4,"temperature_max_c":25/);
  assert.match(correction, /"temperature_regimes":\["cool_ambient"\]/);
  assert.match(correction, /原缸养日常参考20–24℃仍保留/);
  assert.match(correction, /prior routine aquarium reference of 20–24°C remains/);
  assert.match(correction, /ornamentalfish\.org/);
  assert.match(correction, /Unexpected goldfish temperature parameter/);
  assert.doesNotMatch(correction, /delete from|alter table|update public\./i);
});
