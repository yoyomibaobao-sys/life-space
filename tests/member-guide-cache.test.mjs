import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
const root=process.cwd();
test("owner-scoped member cache, exact aliases and unchanged-page reuse", async()=>{
 const result=await build({entryPoints:[path.join(root,"lib/member-guide-cache.ts")],absWorkingDir:root,bundle:true,platform:"node",format:"esm",write:false,
 alias:{"@":root},plugins:[{name:"supabase-test",setup(b){
 b.onResolve({filter:/^@\/lib\/supabase$/},()=>({path:"supabase",namespace:"stub"}));
 b.onLoad({filter:/.*/,namespace:"stub"},()=>({contents:"export const supabase=globalThis.__guideSupabase",loader:"js"}));
 }}]});
 const owner="owner-a",id="00000000-0000-4000-8000-000000000001";
 const row={id,catalog:{id,is_active:true,common_name:"山茶花",category:"flower",aliases:[{alias_name:"茶花",relation_type:"exact"}]},detail:{parameters:{species_id:id,sun_score:5},growth_cycle:null,care_guide:{summary:"verified"}}};
 let calls=0;
 globalThis.__guideSupabase={auth:{getUser:async()=>({data:{user:{id:owner}},error:null}),getSession:async()=>({data:{session:{user:{id:owner}}},error:null})},
 rpc:async()=>{calls++;return {error:null,data:{owner_id:owner,kind:"plant",language:"zh",offset:0,count:1,revision:"0123456789abcdef0123456789abcdef",unchanged:false,rows:[row]}}}};
 try{
 const m=await import("data:text/javascript;base64,"+Buffer.from(result.outputFiles[0].text).toString("base64"));
 assert.equal(await m.readMemberGuideDetail(null,"plant","zh",id),null);
 await m.refreshMemberGuideLibrary(owner,"plant","zh",()=>true);
 const saved=await m.readMemberGuideDetail(owner,"plant","zh","茶花");
 assert.equal(saved.row.id,id);
 assert.equal(saved.row.detail.care_guide.summary,"verified");
 assert.equal(await m.readMemberGuideDetail("owner-b","plant","zh",id),null);
 assert.equal(await m.readMemberGuideDetail(owner,"plant","en",id),null);
 assert.equal(await m.refreshMemberGuideLibrary(owner,"plant","zh",()=>false),false);
 const before=calls;
 await m.refreshMemberGuideLibrary(owner,"plant","zh",()=>true);
 assert.equal(calls,before);
 await m.refreshMemberGuideLibrary(owner,"plant","zh",()=>true,true);
 assert.equal(calls,before+1,"app startup or reconnect checks versions even within 24 hours");
 assert.equal(await m.rememberMemberGuideDetail(owner,"plant","zh",{...row,detail:null}),false);
 } finally {delete globalThis.__guideSupabase;}
});
test("batch candidate inherits member authorization, without new elevated privileges",()=>{
 const sql=readFileSync("supabase/migrations/20261128225634_member_guide_cache_pages.sql","utf8");
 assert.match(sql,/security invoker/i);
 assert.match(sql,/get_plus_plant_guide\(c\.id, p_language\)/);
 assert.match(sql,/get_member_guide_content\(c\.id, p_language\)/);
 assert.match(sql,/revoke all[\s\S]*from public, anon, authenticated/i);
 assert.match(sql,/grant execute[\s\S]*to authenticated/i);
 assert.doesNotMatch(sql,/security definer|alter table|insert into|update public\./i);
});
