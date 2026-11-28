import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {guideText, guideTextItems} from "../lib/guide-content-display.ts";

test("all authored guide text survives including identical items, temperature, pH, units, stages", () => {
 const items=["种子在25℃下催芽；幼苗25℃时移栽。","成株25℃时正常生长。","Water at 25°C.","叶片在25°斜角下遮阴。","pH 6.5～7.0，EC 1.2 mS/cm。","第六条：苗期每日检查。","第七条：采收后降温。","Water at 25°C.","A  10%.","a 10%."];
 const original=items.join("\n");
 assert.equal(guideText(original),original);
 assert.deepEqual(guideTextItems(original),items);
 assert.deepEqual(guideTextItems("相同\n相同"),["相同","相同"]);
});
test("shared web and APP guide display renders all fields and does not filter or deduplicate authored content",()=>{
 const plant=readFileSync("app/plant/[id]/page.tsx","utf8");
 const guide=readFileSync("components/plant-detail/GuideDetailView.tsx","utf8");
 const cache=readFileSync("lib/offline-guide-directory.ts","utf8");
 const shell=readFileSync("mobile-offline-src/main.tsx","utf8");
 assert.doesNotMatch(plant,/withoutTemperatureValueSentences|items\.slice\(0, 5\)|splitGuideItems\([^)]*\)\.slice/);
 assert.match(plant,/guideText\(careGuide\?\.climate_timing_note\)/);
 assert.match(plant,/guideText\(parameters\?\.temperature_note\)/);
 assert.doesNotMatch(plant,/longLived && cycle/);
 assert.doesNotMatch(cache,/cleanText\(row\.overview(?:Zh|En), 2_000\)/);
 assert.doesNotMatch(guide,/uniqueGuideItems/);
 for (const field of ["parameters","cycle.stages","sections","cautions","sources"]) assert.ok(new RegExp("content\\."+field.replace(".","\\.")+"\\s*\\.map").test(guide),field);
 assert.match(guide,/contentSection\.items\.map/);
 assert.match(shell,/<PlantDetailContent/);
 assert.match(shell,/<GuideDetailView/);
 assert.match(guide,/canReadFull && content\.parameters\.length/);
});
