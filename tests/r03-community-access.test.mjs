import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12,"0");
const viewer = id(1), owner = id(2), archive = id(11), privateArchive = id(12);
const record = id(21), second = id(22), hidden = id(23), privateRecord = id(24);
const comment = id(31), card = id(41), otherCard = id(42), market = id(51), otherMarket = id(52);

test("R03 community SQL executes in isolated PostgreSQL with public/private and identity boundaries", async () => {
  const db = new PGlite();
  const asUser = async (uid, role = "authenticated") => {
    await db.exec("reset role; set role " + role);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [uid]);
  };
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema private;
      grant usage on schema auth,public to anon,authenticated;
      create function auth.uid() returns uuid language sql stable as
        $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create table public.profiles(id uuid primary key);
      create table auth.users(id uuid primary key);
      insert into public.profiles values ('${viewer}'),('${owner}');
      insert into auth.users select id from public.profiles;
      create table public.archives(id uuid primary key,user_id uuid,is_public boolean,trashed_at timestamptz,trash_entry_id uuid);
      create table public.records(id uuid primary key,archive_id uuid,user_id uuid,visibility text,trashed_at timestamptz,trash_entry_id uuid);
      create table public.record_moderation_states(record_id uuid primary key,is_hidden boolean);
      insert into public.archives values ('${archive}','${owner}',true,null,null), ('${privateArchive}','${owner}',false,null,null);
      insert into public.records values
        ('${record}','${archive}','${owner}','public',null,null),
        ('${second}','${archive}','${owner}','public',null,null),
        ('${hidden}','${archive}','${owner}','public',null,null),
        ('${privateRecord}','${privateArchive}','${owner}','private',null,null);
      insert into public.record_moderation_states values ('${hidden}',true);
      alter table public.archives enable row level security;
      create policy archive_read on public.archives for select using(is_public or user_id=auth.uid());
      grant select on public.archives to anon,authenticated;
      create table public.archive_follows(archive_id uuid,user_id uuid,primary key(archive_id,user_id));
      alter table public.archive_follows enable row level security;
      create policy "archive follows allow read" on public.archive_follows for select using(true);
      create policy "archive follows allow insert own" on public.archive_follows for insert to authenticated with check(user_id=auth.uid());
      grant select on public.archive_follows to anon,authenticated;
      grant insert on public.archive_follows to authenticated;
      insert into public.archive_follows values ('${privateArchive}','${owner}');
      create table public.comments(id uuid primary key,record_id uuid,user_id uuid,content text,created_at timestamptz default now());
      alter table public.comments enable row level security;
      create function public.can_access_record(p_record_id uuid) returns boolean language sql stable security definer as
        $$select exists(select 1 from public.records r join public.archives a on a.id=r.archive_id left join public.record_moderation_states s on s.record_id=r.id where r.id=p_record_id and (r.user_id=auth.uid() or (a.is_public and r.visibility='public' and not coalesce(s.is_hidden,false))))$$;
      create policy comments_select on public.comments for select using(public.can_access_record(record_id));
      create policy comments_insert on public.comments for insert to authenticated with check(user_id=auth.uid() and public.can_access_record(record_id));
      create policy comments_update_own on public.comments for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
      grant select on public.comments to anon,authenticated;
      grant insert,update on public.comments to authenticated;
      create table public.experience_card_comments(id uuid primary key,card_id uuid,user_id uuid,content text,created_at timestamptz default now());
      create table public.market_comments(id uuid primary key,market_post_id uuid,user_id uuid,parent_comment_id uuid,content text,created_at timestamptz default now());
      grant select,update on public.experience_card_comments,public.market_comments to authenticated;
      insert into public.experience_card_comments values ('${id(32)}','${card}','${viewer}','old',now());
      insert into public.market_comments values ('${id(33)}','${market}','${viewer}',null,'old',now());
      create table public.notifications(id uuid primary key default gen_random_uuid(),user_id uuid,type text,title text,body text,related_url text,metadata jsonb);
      create function public.is_app_admin(uuid) returns boolean language sql stable as $$select false$$;
      create function public.create_notification(uuid,uuid,text,text,text,uuid,uuid,uuid,text,jsonb) returns void language sql security definer as $$select null::void$$;
    `);
    await db.exec(read("supabase/migrations/20260910220927_add_support_submission_workflow.sql"));
    await db.exec(read("supabase/migrations/20261030231006_adm_safety_reports_review_groups.sql"));
    await db.exec(read("supabase/migrations/20261101082245_adm_reports_records_only_forward.sql"));
    const publicSql = read("supabase/migrations/20261202090000_restore_guest_public_record_browsing.sql");
    const publicEnd = publicSql.indexOf("create or replace function public.is_record_hidden_for_current_owner(");
    assert.ok(publicEnd > 0);
    await db.exec(publicSql.slice(0, publicEnd));
    const sql = read("supabase/migrations/20261202090001_r03_5_permission_enforcement.sql");
    const start = sql.indexOf("-- R03 community access is independent");
    assert.ok(start > 0);
    await db.exec(sql.slice(start,sql.lastIndexOf("commit;")));
    const report = async target => (await db.query("select public.submit_support_submission('report','other_severe','Test',null,'record',$1,null) as result",[target])).rows[0].result;
    await asUser(viewer);
    await db.query("insert into public.archive_follows values($1,$2)",[archive,viewer]);
    await assert.rejects(db.query("insert into public.archive_follows values($1,$2)",[privateArchive,viewer]),/row-level security/);
    assert.equal((await db.query("select * from public.archive_follows where archive_id=$1",[privateArchive])).rows.length,0);
    await db.query("insert into public.comments(id,record_id,user_id,content) values($1,$2,$3,'old')",[comment,record,viewer]);
    await db.query("update public.comments set content='new' where id=$1",[comment]);
    assert.equal((await db.query("select content from public.comments where id=$1",[comment])).rows[0].content,"new");
    await assert.rejects(db.query("update public.comments set record_id=$1 where id=$2",[second,comment]),/comment_identity_immutable/);
    await assert.rejects(db.query("update public.experience_card_comments set card_id=$1 where id=$2",[otherCard,id(32)]),/comment_identity_immutable/);
    await assert.rejects(db.query("update public.market_comments set market_post_id=$1 where id=$2",[otherMarket,id(33)]),/comment_identity_immutable/);
    await assert.rejects(db.query("insert into public.comments(id,record_id,user_id,content) values($1,$2,$3,'private')",[id(35),privateRecord,viewer]),/row-level security/);
    const first = await report(record);
    assert.equal(first.ok,true);
    assert.equal((await report(record)).id,first.id);
    assert.equal((await report(hidden)).error,"target_unavailable");
    assert.equal((await report(privateRecord)).error,"target_unavailable");
    await asUser(owner);
    assert.equal((await db.query("select * from public.archive_follows where archive_id=$1",[privateArchive])).rows.length,1);
    await asUser("","anon");
    assert.equal((await db.query("select * from public.archive_follows where archive_id=$1",[privateArchive])).rows.length,0);
    await assert.rejects(db.query("insert into public.archive_follows values($1,$2)",[archive,owner]),/permission denied|row-level security/);
    await assert.rejects(report(record),/permission denied/);
  } finally {
    await db.close();
  }
});
