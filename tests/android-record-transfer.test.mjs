import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const read = file => readFileSync(file, "utf8").replaceAll("\r\n", "\n");
const component = read("components/archive-detail/ArchiveRecordCard.tsx");
function evaluate(code, result, args={}) {
  const {outputText} = ts.transpileModule(code, {
    compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext},
  });
  return Function(...Object.keys(args), outputText + "\nreturn " + result)(...Object.values(args));
}

test("plant links require same category and ID, or exact legacy name without an ID", () => {
  const page = read("app/plant/[id]/page.tsx");
  const filter = evaluate(page.match(/function buildArchiveMatchFilter[\s\S]*?\n}/)[0], "buildArchiveMatchFilter");
  assert.equal(page.match(/select\(archiveSelect\)\.eq\("category", "plant"\)/g).length, 2);
  for (const [term,other] of [["青梅","青梅蜜"],["宠物鸡","红烧鸡"],["鸡","宠物鸡"],["A_B","A-B"]]) {
    const query = filter("guide", [term,term]);
    assert.equal(query, 'species_id.eq.guide,and(species_id.is.null,system_name.eq."'+term+'"),and(species_id.is.null,system_name.is.null,species_name_snapshot.eq."'+term+'")');
    assert.ok(!query.includes(other));
  }
  assert.ok(filter("guide",['A",title.eq.x']).includes(JSON.stringify('A",title.eq.x')));
  const other = read("components/plant-detail/GuideDetailView.tsx");
  assert.match(other, /\.eq\("category", entry.category\).eq\("system_name", entry.name\)/);
  assert.doesNotMatch(other, /\.ilike\("system_name"/);
});

test("Android edit keeps multiple picks in memory until the user saves once", async () => {
  const code=component.slice(component.indexOf("  async function handleAddMediaFiles"),component.indexOf("  async function saveRecordPatch"));
  const calls=[];
  const handlers=evaluate('let previewFiles=[], addingMedia=false; const setPreviewFiles=x=>previewFiles=typeof x==="function"?x(previewFiles):x; const setAddingMedia=x=>addingMedia=x;'+code,
    '({pick:handleAddMediaFiles, save:()=>commitPhotos(previewFiles), cancel:()=>setPreviewFiles([]), count:()=>previewFiles.length})',
    {androidAppMode:true,web:false,savingWithPhotos:false,editPanelOpen:true,canUploadOrHelp:true,item:{id:"row"},plusPhotos:true,editQuality:"high",
     cameraInputRef:{},chooseInputRef:{},setCompleted:()=>{},setConfirmedCount:()=>{},setFailedUpload:()=>{},setBatchFull:()=>{},onAddMedia:async(...args)=>calls.push(args)});
  await handlers.pick(["cancelled"]);
  handlers.cancel();
  await handlers.save();
  await handlers.pick(["first"]);
  await handlers.pick(["second","third"]);
  assert.equal(handlers.count(),3);
  assert.equal(calls.length,0);
  await Promise.all([handlers.save(),handlers.save()]);
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0][1],["first","second","third"]);
  assert.equal(calls[0][2].quality,"high");
  assert.equal(typeof calls[0][2].confirmed, "function");
  assert.equal(handlers.count(),0);
  assert.match(component,/onSaved=\{\(patch\) => \{[^]*?void commitPhotos\(previewFiles\)/);
});

test("progress measures actual main and thumbnail bytes, HTTP failure is not success", async () => {
  const source=read("lib/media-storage-upload.ts");
  let request;
  class Xhr {
    upload={};
    open(method,url){this.method=method; this.url=url;}
    setRequestHeader(){}
    send(file){this.file=file;request=this;}
  }
  const {sendWithProgress,photoByteProgress}=evaluate(source.slice(source.indexOf("function sendWithProgress"),source.indexOf("export async function uploadMediaStorageObject")).replace("export function","function"),"({sendWithProgress, photoByteProgress})",{XMLHttpRequest:Xhr});
  const events=[];
  const main=new Blob(["12345678"]);
  const thumb=new Blob(["12"]);
  const progress=photoByteProgress(main,thumb,f=>events.push(f));
  const response=sendWithProgress("/photo",{body:main},progress.primary);
  assert.equal(request.file,main);
  request.upload.onprogress({lengthComputable:false,loaded:1,total:0});
  request.upload.onprogress({lengthComputable:true,loaded:4,total:8});
  request.upload.onprogress({lengthComputable:true,loaded:8,total:8});
  request.status=200;
  request.onload();
  assert.equal((await response).ok,true);
  const second=sendWithProgress("/thumb",{body:thumb},progress.thumbnail);
  request.upload.onprogress({lengthComputable:true,loaded:1,total:2});
  request.upload.onprogress({lengthComputable:true,loaded:2,total:2});
  request.status=403;
  request.onload();
  assert.equal((await second).ok,false);
  assert.deepEqual(events,[0.4,0.8,0.9,1]);
  const lost=sendWithProgress("/photo",{body:main},progress.primary);
  request.onabort();
  await assert.rejects(lost,/interrupted/);
});

test("manual sync receipt counts distinct projects and only fully confirmed records", () => {
  const rail=read("components/mobile/PendingUploadRail.tsx");
  const {uploadReceipt,receiptText}=evaluate(rail.slice(rail.indexOf("export function uploadReceipt"),rail.indexOf("type Props")).replaceAll("export function","function"),"({uploadReceipt,receiptText})");
  const row={success:true,cloudArchiveId:"p",archiveUpdated:true,recordCount:3,confirmedRecords:3};
  const onlyProject={...row,confirmedRecords:0,recordCount:0};
  const describe=rows=>receiptText(uploadReceipt({},rows).receipt,true);
  assert.equal(describe([row,onlyProject]),"3 条记录、1 个项目已上传成功");
  assert.equal(describe([{...row,archiveUpdated:false}]),"3 条记录已上传成功");
  assert.equal(describe([onlyProject]),"1 个项目已上传成功");
  assert.equal(describe([{...onlyProject,archiveUpdated:false,confirmedRecords:1}]),"1 条记录已上传成功");
  const partial=uploadReceipt({},[{...row,success:false,confirmedRecords:2}]);
  assert.equal(partial.phase,"failed");
  assert.equal(receiptText(partial.receipt,true),"2 条记录、1 个项目已上传成功");
  assert.equal(describe([]),"");
});

test("photo completion requires confirmation for create, edit and offline transfer", () => {
  const ui=read("components/mobile/PhotoTransfer.tsx");
  const label=evaluate(ui.slice(ui.indexOf("export function photoUploadLabel"),ui.indexOf("function Photo(")).replace("export function","function"),"photoUploadLabel");
  assert.equal(label(true,0.51,false),"上传中 51%");
  assert.equal(label(true,1,false),"核对中");
  assert.equal(label(true,1,true),"上传完成");
  assert.match(read("app/archive/[id]/AddRecord.tsx"),/if \(bytes > 0\).*confirmPhoto\(photo.file\)/);
  assert.match(read("lib/cloud-record-media.ts"),/uploaded.push\(row\);\s*progress.*\s*confirmed\?\.\(uploaded.length, row.id\)/);
  assert.match(read("lib/pending-cloud-sync.ts"),/await syncImage\([^]*?confirmedImageIds.push\(image.id\)/);
  const preview=component.indexOf("&& progressSlot}");
  assert.ok(preview>=0 && preview<component.indexOf("<EditRecord confirmEdit"));
});

test("no interim project or experience cover, compact note editing, persistent clean-mode paging",()=>{
  const project=read("components/archive-ui/CloudArchiveDetailController.tsx");
  assert.doesNotMatch(project,/<DetailFrame[^>]*cover=/);
  assert.doesNotMatch(read("components/experience-card/ExperienceOverview.tsx"),/<img.*src=\{cover\}/);
  assert.match(read("components/EditRecord.tsx"),/ref=\{textareaRef\} rows=\{1\}/);
  assert.match(read("components/archive-detail/ArchiveLightbox.tsx"),/!mobileToolbarVisible && <div[^]*?index \+ 1\}\/\{images.length[^]*?go\(step\)/);
});
