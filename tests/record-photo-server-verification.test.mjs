import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
const OWNER="f99fd44d-820f-41f2-ad4e-85feb7c990a6";
const RECORD="42ddbbff-8de4-485c-90f3-55936393d7be";
const ID="724286b6-cc2c-45eb-8a85-a6b2f9fc9c55";
const PATH=OWNER+"/"+RECORD+"/photo.jpg";
const fixture=(w,h)=>new Blob([Uint8Array.from([
  255,216,255,192,0,17,8,h>>8,h&255,w>>8,w&255,3,
  1,17,0,2,17,1,3,17,1,255,218,0,12,3,1,0,2,0,3,0,0,63,0,10,20,255,217
])],{type:"image/jpeg"});
const mocks={
  "@/lib/server/authenticated-request":'export async function getAuthenticatedRequestClient(){return globalThis.__photoServer.user};export function hasValidMutationOrigin(){return globalThis.__photoServer.origin}',
  "@/lib/supabaseAdmin":'export function getSupabaseAdmin(){return globalThis.__photoServer.admin}',
};
const bundled=await build({entryPoints:["app/api/media/verify-record-photo/route.ts"],bundle:true,
  write:false,platform:"node",format:"esm",plugins:[{name:"photo-server-mock",setup(b){
    b.onResolve({filter:/^@\/lib\/(server\/authenticated-request|supabaseAdmin)$/},args=>({path:args.path,namespace:"mock"}));
    b.onLoad({filter:/.*/,namespace:"mock"},args=>({contents:mocks[args.path],loader:"js"}));
  }}]});
const {POST}=await import("data:text/javascript;base64,"+Buffer.from(bundled.outputFiles[0].contents).toString("base64"));
function state(options={}) {
  const t={user:{userId:OWNER},origin:true,calls:[],downloads:0,object:fixture(1800,1200),row:{
    reservation_id:ID,object_id:ID,object_version:"storage-v1",path_kind:"main",reserved_bytes:1024,
    standard_required:true,already_verified:false},mark:true,...options};
  t.admin={async rpc(name,args){t.calls.push([name,args]);return name.startsWith("get_")?{data:t.row?[t.row]:[],error:null}:{data:t.mark,error:null};},
    storage:{from(bucket){assert.equal(bucket,"media");return {async download(path){assert.equal(path,PATH);t.downloads++;return {data:t.object,error:null}}}}}};
  globalThis.__photoServer=t;return t;
}
const call=(path=PATH)=>POST(new Request("https://example.invalid/api/media/verify-record-photo",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({path,width:1,height:1,quality:"standard"})}));
test("verification rejects unauthenticated, cross-owner, and unknown reservation before storage read",async()=>{
  let t=state({user:null});assert.equal((await call()).status,401);assert.equal(t.calls.length,0);
  t=state();assert.equal((await call(ID+"/"+RECORD+"/photo.jpg")).status,403);assert.equal(t.calls.length,0);
  t=state({row:null});assert.equal((await call()).status,403);assert.equal(t.downloads,0);
});
test("server reads real bytes, binds measured dimensions and object version",async()=>{
  const t=state();assert.equal((await call()).status,200);assert.equal(t.downloads,1);
  assert.equal(t.calls[1][0],"record_r03_record_photo_verification");
  assert.equal(t.calls[1][1].p_width,1800);assert.equal(t.calls[1][1].p_height,1200);
  assert.equal(t.calls[1][1].p_object_version,"storage-v1");assert.equal(t.calls[1][1].p_actual_bytes,t.object.size);
});
test("oversized photo and tampered JPEG never produce proof",async()=>{
  let t=state({object:fixture(2400,1800)});assert.equal((await call()).status,422);assert.equal(t.calls.length,1);
  t=state({object:new Blob(["not a JPEG"],{type:"image/jpeg"})});assert.equal((await call()).status,422);assert.equal(t.calls.length,1);
});
test("verification race or denied proof fails closed, Plus and verified retry skip download",async()=>{
  let t=state({mark:false});assert.equal((await call()).status,409);
  t=state();t.row.standard_required=false;assert.equal((await call()).status,200);assert.equal(t.downloads,0);
  t=state();t.row.already_verified=true;assert.equal((await call()).status,200);assert.equal(t.downloads,0);
});
test("all seven attachment paths use shared verification and SQL proof is service-only",()=>{
  for(const path of ["app/archive/[id]/AddRecord.tsx","app/archive/[id]/page.tsx",
    "lib/cloud-record-media.ts","lib/cloud-record-photo-recovery.ts","lib/cloud-quick-capture-record.ts",
    "lib/local-to-cloud-sync.ts","lib/pending-cloud-sync.ts"]){
    const code=readFileSync(path,"utf8");assert.match(code,/await assertRecordPhotoAttachmentsVerified\(/,path);
  }
  const sql=readFileSync("supabase/migrations/20261202090001_r03_5_permission_enforcement.sql","utf8");
  assert.match(sql,/grant execute on function public\.record_r03_record_photo_verification\([^)]+\)\s+to service_role/);
  assert.match(sql,/o\.id=v\.object_id and o\.version=v\.object_version/);
  assert.match(sql,/record_photo_verification_required/);
});
