import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import ts from "typescript";
import vm from "node:vm";

const src = fs.readFileSync("components/archive-ui/CloudArchiveDetailController.tsx","utf8");
const ast = ts.createSourceFile("detail.tsx",src,ts.ScriptTarget.Latest,true);
const body = ast.statements.find(node=>ts.isFunctionDeclaration(node) && node.name?.text==="CloudArchiveDetailController").body;
const helpers = body.statements.filter(node=>ts.isFunctionDeclaration(node) &&
  ["patchRecord","removeImage","addImages","patchArchive"].includes(node.name.text));
const js = ts.transpileModule(helpers.map(fn=>fn.getText(ast)).join("\n"),
  {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;

function runtime() {
  const ctx = {
    detail:{archive:{title:"before"},records:[{id:"r",note:"before",media:[{id:"old"}]}]},
    hasLiveAccess:()=>true,hasVerifiedOwner:()=>true,hasPublicationAccess:()=>true,
    userId:"user",archiveId:"project",mediaLocks:{current:new Set()},attributeLock:{current:false},
    hidden:[],calls:[],busy:false,recordCopy:{delete_failed:"failed",save_failed:"failed"},
    language:"zh",setError(){},getBehaviorRestrictionErrorText:()=>null,
    setDetail(fn){ctx.detail=fn(ctx.detail);},
    setHiddenImages(fn){ctx.hidden=fn(ctx.hidden);},
    changed(fields){ctx.calls.push(fields);},
    setAttributeDraft(fields){ctx.draft=fields;},
  };
  vm.runInNewContext(js,ctx);
  return ctx;
}
test("image deletion is immediate, guarded against double taps and rolls back on rejection", async()=>{
  const ctx=runtime(), gate=Promise.withResolvers();
  ctx.requestCloudTrash=()=>gate.promise;
  const pending=ctx.removeImage("r","old");
  assert.equal(ctx.hidden[0],"old");
  await assert.rejects(ctx.removeImage("r","old"));
  gate.resolve(false);
  await assert.rejects(pending);
  assert.equal(ctx.hidden.length,0);
  assert.equal(ctx.calls.length,0);
  assert.equal(ctx.detail.records[0].media[0].id,"old");
  ctx.requestCloudTrash=async()=>true;
  await ctx.removeImage("r","old");
  assert.equal(ctx.detail.records[0].media.length,0);
  assert.equal(ctx.calls[0].coverMediaId,null);
});
test("a note saved during an upload survives media completion",async()=>{
  const ctx=runtime(), gate=Promise.withResolvers();
  ctx.uploadCloudRecordImages=()=>gate.promise;
  ctx.attachMediaDisplayUrls=async(_,rows)=>rows;
  ctx.supabase={};
  const pending=ctx.addImages("r",[]);
  ctx.patchRecord("r",{note:"updated"});
  gate.resolve([{id:"new"}]);
  await pending;
  assert.equal(ctx.detail.records[0].note,"updated");
  assert.equal(ctx.detail.records[0].media.length,2);
  assert.equal(ctx.calls[0].latest_record_note,"updated");
});
test("attribute draft displays before server response and failed writes never reach the card",async()=>{
  const ctx=runtime(), gate=Promise.withResolvers();
  ctx.supabase={from(){return this},update(){return this},eq(){return this},is(){return this},select(){return this},single(){return gate.promise}};
  const pending=ctx.patchArchive({title:"draft"},true);
  assert.equal(ctx.draft.title,"draft");
  gate.resolve({error:new Error("rejected")});
  await assert.rejects(pending);
  assert.equal(ctx.draft,null);
  assert.equal(ctx.detail.archive.title,"before");
  assert.equal(ctx.calls.length,0);
  ctx.supabase.single=async()=>({data:{id:"project",user_id:"user",title:"saved"}});
  await ctx.patchArchive({title:"saved"},true);
  assert.equal(ctx.detail.archive.title,"saved");
  assert.equal(ctx.calls[0].title,"saved");
});
