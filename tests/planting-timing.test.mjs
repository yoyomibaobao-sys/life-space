import test from "node:test";
import assert from "node:assert/strict";
import { evaluateTiming, validInput } from "../lib/server/planting-timing.mjs";

// V28 score.js SHA1 f59bb282e865ba0159882e6dd946815168ccdc5c
const input = {
  recentLow: 12,
  recentHigh: 22,
  d30: 9,
  d60: 10,
  low: -7,
  high: 40,
  date: "2026-04-01",
  latitude: 30,
  hemisphere: "N",
};
const sample = {
  n: "丝瓜",
  t: null,
  e: ["幼嫩果实"],
  season: ["warm_season"],
  gm: 20,
  gx: 30,
  lo: 22,
  hi: 32,
  slow: 12,
  sl: 10,
  sh: 36,
  frost: 5,
  ll: 0,
  scorch: 40,
  lh: 45,
  gd: 7,
  sd: 25,
  d1: 46,
  d2: 53,
  u: "day",
  photo: "day_neutral",
  crit: null,
  trigger: ["flowering", "fruiting"],
  sens: 2,
  pn: null,
  pts: [
    {
      use: "advisory",
      max_c: 30,
      min_c: 25,
      stage: "fruiting",
      medium: "air",
      metric: "optimal_range",
    },
  ],
};
test("V28 rejects incomplete or invalid climate conditions", () => {
  for (const invalid of [
    { date: "2026-02-29" },
    { latitude: 91 },
    { recentHigh: 5 },
    { low: null },
    { hemisphere: "E" },
    { d60: 14 },
    { d30: "" },
  ])
    assert.equal(validInput({ ...input, ...invalid }), false);
  assert.ok(
    validInput({ ...input, date: "2024-02-29", latitude: 0, hemisphere: "S" }),
  );
});
test("V28 spring reference, dynamic IDs and private scoring fields", () => {
  const plant = { ...sample, id: "guide", aliases: ["alias"] };
  const { results } = evaluateTiming(input, [plant]);
  assert.equal(results.length, 1);
  const [x] = results;
  assert.equal(x.id, plant.id);
  assert.deepEqual(x.aliases, plant.aliases);
  assert.equal(x.stars, 5);
  assert.equal(x.why, "预计在不利气候到来前完成正常采收。");
  assert.equal(x.cycle, "46～53天");
  assert.ok(x.basis.length);
  for (const key of ["pn", "pts", "trigger", "ll", "lh", "photo", "gm", "gx"])
    assert.ok(!(key in x));
});
