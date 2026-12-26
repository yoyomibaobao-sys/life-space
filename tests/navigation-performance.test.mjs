import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { transformSync } from "esbuild";

const source = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const compile = code => transformSync(code, {loader: "tsx"}).code;

test("thumbnail warmup shares in-flight work and releases slots on error", () => {
  const lib = source("lib/android-first-screen.ts");
  const images = [];
  const warm = new Function("Image", compile(lib.slice(lib.indexOf("const warming"), lib.indexOf("export function firstScreen"))
    .replace("export function warmThumbnails", "function warmThumbnails")) + ";return warmThumbnails")(
    class { constructor() { images.push(this); } }
  );
  const urls = Array.from({length: 10}, (_, index) => "https://test.invalid/" + index);
  warm([null, urls[0], urls[0]]);
  warm(urls);
  assert.deepEqual(images.map(image => image.src), urls.slice(0, 8));
  images[0].onerror();
  images[1].onload();
  warm([urls[0], urls[9]]);
  assert.deepEqual(images.slice(8).map(image => image.src), [urls[0], urls[9]]);
});

test("confirmed record deletions keep the other rows and discard out-of-order counts", async () => {
  const page = source("app/archive/[id]/page.tsx");
  const start = page.indexOf("onRecordDeleted={") + "onRecordDeleted={".length;
  const end = page.indexOf("}}", start);
  const updates = [];
  let records = [{id:"a"}, {id:"b"}, {id:"c"}];
  let archive = {id:"project", user_id:"owner", record_count:3};
  let reloads = 0;
  const query = {select:()=>query, eq:()=>query, maybeSingle:()=>query};
  const env = {
    activeArchive:archive, id:archive.id, isOwner:true, deletionRevision:{current:0},
    setRecords:fn=>{records=fn(records);}, setArchive:fn=>{archive=fn(archive);},
    setHelpTarget:()=>{}, setExperienceCardCount:()=>{}, setReloadKey:()=>{reloads++;},
    supabase:{from:()=>query},
    readArchiveWithDeadline:()=>new Promise(resolve=>updates.push(count=>resolve([{data:{record_count:count}}, {count:0}]))),
  };
  const remove = new Function(...Object.keys(env), compile("const remove = " + page.slice(start,end+1)) + ";return remove")(...Object.values(env));
  remove("a");
  remove("b");
  assert.deepEqual(records,[{id:"c"}]);
  updates[1](1);
  updates[0](2);
  await Promise.resolve();
  assert.equal(archive.record_count,1);
  assert.equal(reloads,0);
});
