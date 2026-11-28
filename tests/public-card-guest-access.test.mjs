import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";

const sql = readFileSync(new URL("../supabase/migrations/20261128153226_public_experience_and_video_card_reads.sql", import.meta.url),"utf8");
const id = n => "00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const q = n => "'"+id(n)+"'";
test("guest card projections expose only selected public sources and photos, not ordinary records or private cards",async()=>{
 const db=new PGlite();
 try {
 await db.exec(`
 create role anon; create role authenticated; create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to anon, authenticated;
 create table archives(id uuid primary key,user_id uuid,is_public boolean,trashed_at timestamptz,trash_entry_id uuid);
 create table records(id uuid primary key,archive_id uuid,user_id uuid,visibility text,trashed_at timestamptz,trash_entry_id uuid,note text,record_time timestamptz default now(),created_at timestamptz default now(),status_tag text,private_test text);
 create table record_moderation_states(record_id uuid,is_hidden boolean);
 create table experience_cards(id uuid primary key,archive_id uuid,user_id uuid,status text,published_at timestamptz,source_record_count integer,playback_media_ids uuid[],cover_media_id uuid);
 create table experience_card_records(card_id uuid,record_id uuid);
 create table record_tags(record_id uuid,tag text,tag_type text,source text,is_active boolean);
 create table media(id uuid primary key,record_id uuid,user_id uuid,type text,trashed_at timestamptz,trash_entry_id uuid,sort_order int,created_at timestamptz default now(),mime_type text,width int,height int,storage_path text);
 create table video_cards(id uuid primary key,user_id uuid,visibility text);
 create function public.is_experience_card_public(p_card_id uuid) returns boolean language sql stable security definer as $$select false$$;
 alter table records enable row level security;
 create policy records_owner on records for select to anon,authenticated using (auth.uid()=user_id);
 alter table media enable row level security;
 create policy media_owner on media for select to anon,authenticated using (auth.uid()=user_id);
 alter table experience_cards enable row level security;
 create policy experience_cards_select_owner_or_public on experience_cards for select to anon,authenticated using (auth.uid()=user_id or public.is_experience_card_public(id));
 alter table video_cards enable row level security;
 create policy video_cards_select_owner_or_public on video_cards for select to anon,authenticated using (auth.uid() is not null and (auth.uid()=user_id or visibility='public'));
 grant select on records,media,experience_cards,video_cards to anon,authenticated;
 insert into archives(id,user_id,is_public) values(${q(1)},${q(9)},true);
 insert into records(id,archive_id,user_id,visibility,note,private_test) values ${[11,12,13,14].map(n=>"("+[q(n),q(1),q(9),"'public'","'note'","'secret'"].join(",")+")").join(",")};
 insert into experience_cards values(${q(21)},${q(1)},${q(9)},'published',now(),3,array[${q(31)}::uuid],${q(32)}),(${q(22)},${q(1)},${q(9)},'draft',null,3,null,null);
 insert into experience_card_records values ${[21,22].flatMap(c=>[11,12,13].map(n=>"("+q(c)+","+q(n)+")")).join(",")};
 insert into media(id,record_id,user_id,type,sort_order,storage_path) values ${[[31,11],[32,12],[33,13],[34,14]].map(([m,r])=>"("+[q(m),q(r),q(9),"'image'","0","'secret/path'"].join(",")+")").join(",")};
 insert into video_cards values(${q(41)},${q(9)},'public'),(${q(42)},${q(9)},'private');
 `);
 await db.exec(sql);
 await db.exec("set role anon");
 const query=async(s,params=[])=> (await db.query(s,params)).rows;
 assert.equal((await query("select count(*)::int n from records"))[0].n,0);
 assert.equal((await query("select count(*)::int n from media"))[0].n,0);
 assert.deepEqual((await query("select id from experience_cards")).map(r=>r.id),[id(21)]);
 assert.deepEqual((await query("select id from video_cards")).map(r=>r.id),[id(41)]);
 const cards=await query("select * from public.get_public_experience_card_sources($1::uuid[])",[[id(21),id(22)]]);
 assert.equal(cards.length,3);
 assert.ok(cards.every(r=>r.card_id===id(21)&&!Object.hasOwn(r.record,"private_test")));
 assert.deepEqual(cards.flatMap(r=>r.record.media.map(m=>m.id)),[id(31),id(32)]);
 assert.ok(cards.every(r=>r.record.media.every(m=>!Object.hasOwn(m,"storage_path"))));
 for(const [c,m,expected] of [[21,31,true],[21,32,true],[21,33,false],[21,34,false],[22,31,false]]){
 assert.equal((await query("select public.can_read_public_experience_card_media($1,$2) allowed",[id(c),id(m)]))[0].allowed,expected);
 }
 await db.exec("reset role; update records set visibility='private' where id="+q(13)+"; set role anon");
 assert.equal((await query("select count(*)::int n from public.get_public_experience_card_sources($1::uuid[])",[[id(21)]]))[0].n,0);
 assert.equal((await query("select public.can_read_public_experience_card_media($1,$2) allowed",[id(21),id(31)]))[0].allowed,false);
 await db.exec("reset role; update records set visibility='public' where id="+q(13)+"; insert into record_moderation_states values("+q(12)+",true); set role anon");
 assert.equal((await query("select public.is_experience_card_public($1) allowed",[id(21)]))[0].allowed,false);
 }finally{await db.close()}
});
