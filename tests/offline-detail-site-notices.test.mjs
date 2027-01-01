import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("photos reuse URLs across database rereads, release replaced images and never share across owners", async () => {
  function load(path, imports={}) {
    const exports = {};
    const js = ts.transpileModule(read(path), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
    new Function("exports","require",js)(exports, name => imports[name]);
    return exports;
  }
  const { LocalPhotoUrls } = load("lib/local-photo-urls.ts", {"@/lib/local-image-blob":load("lib/local-image-blob.ts")});
  const photos = new LocalPhotoUrls();
  function render(owner,id) {
    const batch = photos.begin(owner,"a");
    const url = batch.read({id, archive_id:"a",record_id:"r", sync:{},blob:new Blob(["test"],{type:"image/jpeg"})});
    batch.finish();
    return url;
  }
  const first = render("one","first");
  assert.match(first,/^blob:/);
  assert.equal(render("one","first"),first);
  const next = render("one","next");
  assert.notEqual(first,next);
  await assert.rejects(fetch(first));
  const other = render("two","next");
  assert.notEqual(other,next);
  photos.releaseExcept();
  await assert.rejects(fetch(other));
});

test("upload refreshes the guarded detail and pending queue without success or failure toasts", () => {
  const shell = read("mobile-offline-src/main.tsx");
  const upload = shell.slice(shell.indexOf("async function refreshAfterUpload"), shell.indexOf("async function uploadPendingProjectOnly") + 2000);
  assert.match(upload,/setSyncRevision\(value => value \+ 1\)/);
  assert.match(shell,/screen.kind === "detail" \? syncRevision : 0/);
  assert.match(shell,/source_cloud_archive_id, syncRevision\]/);
  assert.doesNotMatch(upload,/showToast\(copy.upload|showToast\(result/);
  assert.doesNotMatch(shell,/showToast\(copy.recordSuccess/);
  assert.match(shell,/联网后可操作/);
  assert.match(read("components/archive-ui/DeviceOwnedProjectDetail.tsx"),/pendingCreate \? .*项目待上传/);
  assert.match(read("components/archive-ui/ArchiveProjectDetailView.tsx"),/inert=\{loadingPreview/);
});

test("published notices are public, management is admin-only and only administrators can read or delete replaced and withdrawn notices",async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid',true)::uuid$$;
      create function public.is_app_admin(uuid) returns boolean language sql stable as $$select $1='00000000-0000-0000-0000-000000000001'::uuid$$;
      revoke all on function public.is_app_admin(uuid) from public;
      grant execute on function public.is_app_admin(uuid) to authenticated;
      grant usage on schema auth to anon,authenticated;`);
    await db.exec(read("supabase/migrations/20261231190000_site_notices.sql"));
    await db.exec(read("supabase/migrations/20270101060000_site_notice_history.sql"));
    const history = async () => (await db.query("select title from public.site_notice_history order by title")).rows.map(r=>r.title);
    const clear = "delete from public.site_notice_history returning id";
    const insert = "insert into public.site_notices(title,body) values ('A','B') returning id";
    const list = async () => (await db.query("select title from public.site_notices")).rows.map(r=>r.title);
    await db.exec("set role authenticated; set test.uid='00000000-0000-0000-0000-000000000001'");
    await db.query(insert);
    await assert.rejects(db.query(insert));
    await assert.rejects(db.query("insert into public.site_notices values(2,'old','old')"));
    const replace = "insert into public.site_notices values (1,'C','new') on conflict (id) do update set id=excluded.id,title=excluded.title,body=excluded.body returning id";
    await db.query(replace);
    await db.query(replace);
    assert.deepEqual(await history(),["A"]);
    await assert.rejects(db.query("insert into public.site_notice_history(title,body) values('x','x')"));
    assert.deepEqual((await db.query("select * from public.site_notices")).rows,[{id:1,title:"C",body:"new"}]);
    await db.exec("set role anon");
    await assert.rejects(history());
    await assert.rejects(db.query(clear));
    assert.deepEqual(await list(),["C"]);
    await assert.rejects(db.query(insert));
    await assert.rejects(db.query("update public.site_notices set title='D'"));
    await db.exec("set role authenticated; set test.uid='00000000-0000-0000-0000-000000000002'");
    await assert.rejects(db.query(insert));
    await assert.rejects(db.query(replace));
    assert.deepEqual(await history(),[]);
    assert.equal((await db.query(clear)).rows.length,0);
    assert.equal((await db.query("delete from public.site_notices returning id")).rows.length,0);
    assert.deepEqual(await list(),["C"]);
    await db.exec("set test.uid='00000000-0000-0000-0000-000000000001'");
    assert.equal((await db.query("delete from public.site_notices returning id")).rows.length,1);
    assert.deepEqual(await history(),["A","C"]);
    await db.query("delete from public.site_notice_history where title='A'");
    assert.deepEqual(await history(),["C"]);
    await db.exec("reset role");
    assert.deepEqual(await list(),[]);
    await db.exec("set role anon");
    assert.deepEqual(await list(),[]);
    await db.exec("set role authenticated; set test.uid='00000000-0000-0000-0000-000000000002'");
    assert.deepEqual(await list(),[]);
  } finally { await db.close(); }
});
