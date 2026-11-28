import assert from "node:assert/strict";
import test from "node:test";
import { readCompleteOwnerCloudCatalog, rememberConfirmedCloudCatalog, readConfirmedCloudArchiveIds, updateConfirmedCloudSourceVisibility, isConfirmedCloudSourceMissing } from "../lib/confirmed-cloud-catalog.ts";
import { buildAndroidCloudWorkspace } from "../lib/android-cloud-workspace.ts";
const row = (id, owner="owner-a") => ({id,user_id:owner,trashed_at:null});
const cache = (id,extra={}) => ({id:"cache-"+id, source_cloud_archive_id:id, local_role:"cloud-offline-cache", sync:{status:"synced"},...extra});
const pending = (id,extra={}) => ({local_archive_id:"cache-"+id,cloud_archive_id:id,archive_create_pending:false,record_count:1,image_count:1,failed_record_count:0,failed_image_count:0,...extra});
test("complete cloud catalog supersedes stale cached sources without deleting rows or pending work", () => {
  assert.equal(rememberConfirmedCloudCatalog("owner-a",[row("kept")],1),true);
  const caches=[cache("kept"),cache("deleted"),cache("trashed",{trashed_at:"2026-11-29"})];
  const queue=[pending("deleted")];
  const input={local:[],caches,live:[],pending:queue,preferLive:false,confirmedCloudIds:readConfirmedCloudArchiveIds("owner-a")};
  const before=JSON.stringify({caches,queue});
  const model=buildAndroidCloudWorkspace(input);
  assert.deepEqual(model.normalCache.map(x=>x.source_cloud_archive_id),["kept"]);
  assert.equal(model.counts.cloud,1);
  assert.equal(model.pending[0].recordCount,1);
  assert.equal(model.pending[0].imageCount,1);
  assert.equal(JSON.stringify({caches,queue}),before);
  assert.equal(isConfirmedCloudSourceMissing("owner-a","deleted"),true);
  assert.equal(isConfirmedCloudSourceMissing("owner-b","deleted"),false);
});
test("known trash is excluded even before the first complete inventory", () => {
  const model=buildAndroidCloudWorkspace({local:[],caches:[cache("kept"),cache("trashed",{trashed_at:"2026-11-29"})],live:[],pending:[],preferLive:false});
  assert.deepEqual(model.normalCache.map(x=>x.source_cloud_archive_id),["kept"]);
  assert.equal(model.counts.cloud,1);
});
test("a truncated or foreign inventory never replaces last confirmed catalog", () => {
  assert.equal(rememberConfirmedCloudCatalog("owner-a",[row("one")],1),true);
  assert.equal(rememberConfirmedCloudCatalog("owner-a",[],1),false);
  assert.equal(rememberConfirmedCloudCatalog("owner-a",[row("other","owner-b")],1),false);
  assert.equal(rememberConfirmedCloudCatalog("owner-a",[row("one"),row("one")],2),false);
  assert.deepEqual([...readConfirmedCloudArchiveIds("owner-a")],["one"]);
  assert.equal(rememberConfirmedCloudCatalog("owner-a",[],0),true);
  assert.equal(readConfirmedCloudArchiveIds("owner-a").size,0);
});
test("server-confirmed restore and trash update inventory without rewriting cached content", () => {
  rememberConfirmedCloudCatalog("owner-a",[row("one")],1);
  updateConfirmedCloudSourceVisibility("owner-a","one",false);
  assert.equal(isConfirmedCloudSourceMissing("owner-a","one"),true);
  updateConfirmedCloudSourceVisibility("owner-a","one",true);
  assert.equal(isConfirmedCloudSourceMissing("owner-a","one"),false);
});
test("paged catalog accepts all 501 owner rows and rejects missing pages, drift, errors and foreign rows", async () => {
  const rows=Array.from({length:501},(_,i)=>row(String(i)));
  const complete=await readCompleteOwnerCloudCatalog("owner-a",async(from,to)=>({data:rows.slice(from,to+1),count:501,error:null}));
  assert.equal(complete.error,null); assert.equal(complete.data.length,501);
  for (const fetchPage of [
    async(from,to)=>({data:from?[]:rows.slice(from,to+1),count:501,error:null}),
    async(from,to)=>({data:rows.slice(from,to+1),count:from?500:501,error:null}),
    async(from,to)=>({data:from?null:rows.slice(from,to+1),count:501,error:from?{message:"offline"}:null}),
    async()=>({data:[row("x","owner-b")],count:1,error:null}),
  ]) {
    const result=await readCompleteOwnerCloudCatalog("owner-a",fetchPage);
    assert.ok(result.error);assert.equal(result.data,null);
  }
});
