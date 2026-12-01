import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
const read = (p) => fs.readFileSync(path.join(process.cwd(), p), "utf8");

test("R26 current UI defaults and bilingual Plus offers are 1 GB",()=>{
  const adminSource=read("app/admin/memberships/page.tsx");
  assert.match(adminSource,/\{\s*key:\s*"basic",\s*storageLimitBytes:\s*1_000_000_000,\s*baseMarketPostLimit:\s*30/);
  assert.match(adminSource,/useState\("1000000000"\)/);

  for(const lang of ["zh","en"]){
    const source=read("lib/i18n/"+lang+".ts");
    assert.match(source,/cloud_storage_hint: "[^"]*1 ?GB/);
    assert.match(source,/plan_basic_note: "[^"]*1 ?GB/);
    assert.doesNotMatch(source,/500 ?MB/);
  }
});
