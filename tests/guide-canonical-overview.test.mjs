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
