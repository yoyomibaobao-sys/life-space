import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import path from "node:path";
import {build} from "esbuild";
const root=process.cwd();
test("canonical overview is shared by web and App; member body and stale cache cannot replace it",()=>{
 const plant=readFileSync("app/plant/[id]/page.tsx","utf8");
 const list=readFileSync("app/plant/page.tsx","utf8");
 const guide=readFileSync("components/plant-detail/GuideDetailView.tsx","utf8");
 assert.match(plant,/const catalogResult = await loadPublicPlantCatalogDetail/);
 assert.match(plant,/restoreMemberCache\(user\.id, !catalogRow\)/);
 assert.match(plant,/if \(restorePublicOverview\) setBasicOverview/);
 assert.match(list,/const summary = \(language === "en" \? guideMapEn : guideMap\)/);
 assert.match(list,/if \(offline \|\| loading \|\| !plants\.length\) return/);
 assert.match(guide,/<p className=\{styles\.summary\}>\{summary\}<\/p>/);
 assert.doesNotMatch(guide,/\{content\.overview \|\| summary \|\| copy\.contentPending\}/);
 assert.match(guide,/restoreCache\(user\.id, false\)/);
 assert.match(guide,/if \(restorePublicOverview\) setEntry/);
 assert.match(guide,/content\.overview && content\.overview !== summary/);
});
test("public overview snapshot contains only public catalog fields, never member introductions or parameters",async()=>{
 const bundle=await build({entryPoints:[path.join(root,"lib/offline-guide-directory.ts")],absWorkingDir:root,bundle:true,platform:"node",format:"esm",write:false,alias:{"@":root}});
 const mod=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
 const values=new Map(), oldStorage=globalThis.localStorage, oldWindow=globalThis.window;
 globalThis.localStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
 globalThis.window={dispatchEvent(){}};
 try {
 const id="00000000-0000-4000-8000-000000000001";
 mod.rememberPublicGuideCatalogRows("plant",[{id,common_name:"测试植物",category:"flower",is_active:true,summary_zh:"原正式概要",summary_en:"Original",care_guide:{summary:"私有正文"}}]);
 mod.rememberPublicGuideCatalogRows("plant",[{id,common_name:"测试植物",category:"flower",is_active:true,summary_zh:"新版审核概要",summary_en:"Reviewed",detail:{parameters:["私有参数"]}}]);
 const item=mod.findOfflineGuideEntry(mod.loadOfflineGuideDirectory(),id);
 assert.equal(item.overviewZh,"新版审核概要");
 assert.equal(item.overviewEn,"Reviewed");
 assert.doesNotMatch(JSON.stringify(item),/私有正文|私有参数/);
 mod.rememberGuideDirectory([{id,plantId:id,label:"测试植物",category:"plant",source:"plant_species"}]);
 assert.equal(mod.findOfflineGuideEntry(mod.loadOfflineGuideDirectory(),id).overviewZh,"新版审核概要");
 const guideId="00000000-0000-4000-8000-000000000002";
 mod.rememberPublicGuideCatalogRows("guide",[{id:guideId,name:"测试指引",category:"system",is_active:true,summary:"正式公开概要",content:{overview:"不得进入公开缓存"}}]);
 const guide=mod.findOfflineGuideEntry(mod.loadOfflineGuideDirectory(),guideId);
 assert.equal(guide.overviewZh,"正式公开概要");
 assert.doesNotMatch(JSON.stringify(guide),/不得进入公开缓存/);
 } finally {globalThis.localStorage=oldStorage;globalThis.window=oldWindow;}
});

test("complete public guide snapshots remove renamed, deleted and bundled stale rows without losing plant lookups",async()=>{
 const bundle=await build({entryPoints:[path.join(root,"lib/offline-guide-directory.ts")],absWorkingDir:root,bundle:true,platform:"node",format:"esm",write:false,alias:{"@":root}});
 const mod=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
 const values=new Map(), oldStorage=globalThis.localStorage, oldWindow=globalThis.window;
 globalThis.localStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
 globalThis.window={dispatchEvent(){}};
 const row=(id,name,category)=>({id,name,category,is_active:true,summary:name+" overview"});
 try {
  mod.rememberPublicGuideCatalogRows("guide",[row("a","花架","system"),row("b","堆肥箱","system"),row("c","蝴蝶","insect_fish")]);
  mod.rememberPublicGuideCatalogRows("guide",[row("a","种植支架","system"),row("c","蝴蝶","insect_fish"),row("d","果酱","other")],true);
  const all=()=>mod.loadOfflineGuideDirectory().filter(x=>x.source==="public_guide");
  assert.deepEqual(all().map(x=>[x.id,x.label,x.category]),[["a","种植支架","system"],["c","蝴蝶","insect_fish"],["d","果酱","other"]]);
  assert.ok(mod.loadOfflineGuideDirectory().some(x=>x.category==="plant"&&x.label==="番茄"));
  mod.rememberPublicGuideCatalogRows("guide",[row("a","花架","system"),row("b","堆肥箱","system")]);
  mod.rememberGuideDirectory([{label:"花架",category:"system",source:"builtin"}]);
  assert.equal(all().length,3);
  assert.ok(!mod.loadOfflineGuideDirectory().some(x=>x.category==="system"&&["花架","堆肥箱"].includes(x.label)));
  mod.rememberPublicGuideCatalogRows("guide",[row("a","种植支架","system"),row("a","重复ID","other")],true);
  assert.equal(all().length,3,"invalid snapshot must not replace last good catalog");
  mod.rememberPublicGuideCatalogRows("guide",[row("b","旧目录","system")],true,true);
  assert.equal(all().length,3,"member bootstrap must not overwrite an authoritative public catalog");
  mod.rememberPublicGuideCatalogRows("guide",[],true);
  assert.equal(all().length,0,"confirmed empty catalog is not a reason to resurrect bundled guides");
 } finally {globalThis.localStorage=oldStorage;globalThis.window=oldWindow;}
});

test("public guide list selects one active ID in the requested category",async()=>{
 const bundle=await build({entryPoints:[path.join(root,"lib/public-guide-library.ts")],absWorkingDir:root,bundle:true,platform:"node",format:"esm",write:false,alias:{"@":root}});
 const mod=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
 const rows=[{id:"a",category:"system",name:"花架",source:"preset"},{id:"a",category:"system",name:"种植支架",source:"preset"},{id:"b",category:"insect_fish",name:"蝴蝶",source:"preset"},{id:"c",category:"other",name:"果酱",source:"preset"},{id:"d",category:"system",name:"堆肥箱",source:"preset",is_active:false}];
 assert.deepEqual(mod.selectActivePublicGuideEntries(rows,"system").map(x=>x.name),["种植支架"]);
 assert.deepEqual(mod.selectActivePublicGuideEntries(rows,"insect_fish").map(x=>x.name),["蝴蝶"]);
 assert.deepEqual(mod.selectActivePublicGuideEntries(rows,"other").map(x=>x.name),["果酱"]);
});

test("public section cache preserves hierarchy without persisting protected member filters",async()=>{
 const bundle=await build({entryPoints:[path.join(root,"lib/offline-guide-directory.ts")],absWorkingDir:root,bundle:true,platform:"node",format:"esm",write:false,alias:{"@":root}});
 const mod=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
 const values=new Map(), oldStorage=globalThis.localStorage, oldWindow=globalThis.window;
 globalThis.localStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
 globalThis.window={dispatchEvent(){}};
 try {
  const section={id:"fish",category:"insect_fish",slug:"fish_crustaceans",name:"鱼虾蟹",sort_order:2};
  mod.rememberPublicGuideSections([section]);
  mod.rememberPublicGuideCatalogRows("guide",[{id:"a",name:"金鱼",category:"insect_fish",section_id:"fish",source:"preset",is_active:true,content:{filters:{water_types:["freshwater"]}}}],true);
  assert.equal(mod.loadOfflinePublicGuideSections()[0].slug,"fish_crustaceans");
  assert.equal(mod.findOfflineGuideEntry(mod.loadOfflineGuideDirectory(),"a").sectionId,"fish");
  assert.doesNotMatch([...values.values()].join(""),/freshwater|water_types/);
  mod.rememberPublicGuideSections([section,section]);
  assert.equal(mod.loadOfflinePublicGuideSections().length,1);
 } finally {globalThis.localStorage=oldStorage;globalThis.window=oldWindow;}
});
