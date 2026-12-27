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

test("market cards keep the loaded image through URL rotation and failed replacements", () => {
  const card = source("components/market/MobileMarketFeedCard.tsx");
  const code = compile(card.slice(card.indexOf("function MarketCover"), card.indexOf("const side =")));
  const state = [];
  let cursor;
  function useState(initial) {
    const index = cursor++;
    if (!(index in state)) state[index] = initial;
    return [state[index], value => { state[index] = value; }];
  }
  const render = new Function("React", "useState", "imageStyle", "side", code + ";return MarketCover")(
    {createElement: (tag, props, ...children) => ({tag, props, children})}, useState, {}, 112);
  function images(src, path) {
    cursor = 0;
    return render({src, path, updated: src}).children.flat().filter(el => el?.tag === "img").map(el => el.props);
  }
  const first = images("first", "a")[0];
  assert.equal(images("renewed-before-load", "a")[0].src, "first");
  first.onLoad();
  for (let i = 0; i < 5; i++) {
    assert.deepEqual(images("renewed-" + i, "a").map(img => img.src), ["first"]);
  }
  const pair = images("second", "b");
  assert.deepEqual(pair.map(img => img.style.opacity), [1, 0]);
  pair[1].onError();
  assert.equal(images("second", "b")[0].src, "first");
  images("third", "c")[1].onLoad();
  assert.deepEqual(images("third", "c").map(img => img.src), ["third"]);
});

test("project cover keeps one decoded blob across cache reads and signed URL refreshes", () => {
  const card = source("components/project/ProjectSummaryCard.tsx");
  const code = compile(card.slice(card.indexOf("function StableProjectCover"), card.indexOf("function getInlineTaxonomyAction")));
  const states = [], effects = [], requests = [], revoked = [];
  let index, created = 0;
  function useState(value) {
    const i = index++;
    if (!(i in states)) states[i] = value;
    return [states[i], next => { states[i] = next; }];
  }
  const env = {
    useState,
    useRef(value) { return states[index++] ??= {current: value}; },
    useEffect(fn, deps) {
      const i = index++;
      if (!states[i] || deps.some((d,n) => d !== states[i].deps[n])) {
        effects.push(() => { states[i]?.cleanup?.(); states[i] = {deps, cleanup: fn()}; });
      }
    },
    React: {createElement: (tag, props, child) => ({tag, props, child})},
    UiIcon: "i", styles: {}, IntersectionObserver: undefined,
    URL: {createObjectURL: () => "blob:" + ++created, revokeObjectURL: url => revoked.push(url)},
    Image: class { constructor(){ requests.push(this); } },
  };
  const component = new Function(...Object.keys(env), code + ";return StableProjectCover")(...Object.values(env));
  function render(cover) {
    index = 0;
    const el = component({cover});
    states[0].current = {};
    effects.splice(0).forEach(effect => effect());
    return el.child?.props?.src;
  }
  const local = () => ({kind:"blob", blob:new Blob(), mediaId:"a"});
  render(local());
  render(local());
  requests[0].onload();
  for (let n = 0; n < 5; n++) {
    assert.equal(render(local()), "blob:1");
    assert.equal(render({kind:"url",url:"signed-" + n,mediaId:"a"}), "blob:1");
  }
  assert.equal(requests.length, 1);
  assert.equal(created, 1);
  assert.deepEqual(revoked, []);
  const changed = {kind:"url", url:"new-image", mediaId:"b"};
  assert.equal(render(changed), "blob:1");
  requests[1].onload();
  assert.equal(render(changed), "new-image");
  assert.deepEqual(revoked, ["blob:1"]);
  render(null);
  assert.equal(render(null), undefined);
});
