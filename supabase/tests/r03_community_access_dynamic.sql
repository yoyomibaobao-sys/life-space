-- LOCAL SUPABASE ONLY. R03 registered interactions, private target isolation,
-- comment identity and report visibility. No production writes; rolled back.
begin;

create temporary table r03_community_fixture (
  viewer uuid, owner_id uuid, public_archive uuid, private_archive uuid,
  record_one uuid, record_two uuid, private_record uuid, hidden_record uuid,
  comment_id uuid
);
grant select on r03_community_fixture to anon, authenticated;
insert into r03_community_fixture select
  gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(),
  gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(),
  gen_random_uuid();

insert into public.users (id, username, cloud_enabled)
select viewer, 'r03-community-free', false from r03_community_fixture
union all select owner_id, 'r03-community-owner', false from r03_community_fixture;
insert into public.profiles (id, username)
select viewer, 'r03-community-free' from r03_community_fixture
union all select owner_id, 'r03-community-owner' from r03_community_fixture;

-- Keep real auth foreign keys and signup triggers enabled.
insert into auth.users(id,aud,role,email,created_at,updated_at)
select x.id,'authenticated','authenticated',x.id::text || '@r03-fixture.example.test',now(),now()
from r03_community_fixture c cross join lateral unnest(array[c.viewer,c.owner_id]) x(id);

insert into public.archives (id,user_id,title,category,is_public)
select public_archive,owner_id,'Public project','plant',true from r03_community_fixture
union all select private_archive,owner_id,'Private project','plant',false from r03_community_fixture;
insert into public.records (id,archive_id,user_id,note,record_time,visibility)
select record_one,public_archive,owner_id,'Visible record 1',now(),'public' from r03_community_fixture
union all select record_two,public_archive,owner_id,'Visible record 2',now(),'public' from r03_community_fixture
union all select private_record,private_archive,owner_id,'Private record',now(),'private' from r03_community_fixture
union all select hidden_record,public_archive,owner_id,'Moderated record',now(),'public' from r03_community_fixture;

-- Original Free owners may create and edit their own behavior tags on both
-- public and private records. System tags and another owner's records stay protected.
select set_config('request.jwt.claim.sub',(select owner_id::text from r03_community_fixture),true);
select set_config('request.jwt.claim.role','authenticated',true);
set local role authenticated;
do $$
declare c r03_community_fixture%rowtype;
begin
  select * into c from r03_community_fixture;
  insert into public.record_tags(record_id,tag,tag_type,source,is_active)
    values(c.record_one,'free-public-tag','behavior','user',true),
          (c.private_record,'free-private-tag','behavior','user',true);
  if (select count(*) from public.record_tags
      where record_id in (c.record_one,c.private_record)
        and tag in ('free-public-tag','free-private-tag')
        and source='user' and is_active) <> 2 then
    raise exception 'Original Free owner could not tag own public and private records';
  end if;
  update public.record_tags set is_active=false
    where record_id=c.private_record and tag='free-private-tag';
  if (select is_active from public.record_tags
      where record_id=c.private_record and tag='free-private-tag') is distinct from false then
    raise exception 'Original Free owner could not edit own private-record tag';
  end if;
  begin
    insert into public.record_tags(record_id,tag,tag_type,source,is_active)
      values(c.record_one,'forged-system-tag','behavior','system',true);
    raise exception 'Original Free owner forged a system tag';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

-- A registered non-owner cannot add tags to someone else's public record.
select set_config('request.jwt.claim.sub',(select viewer::text from r03_community_fixture),true);
select set_config('request.jwt.claim.role','authenticated',true);
set local role authenticated;
do $$
declare c r03_community_fixture%rowtype;
begin
  select * into c from r03_community_fixture;
  begin
    insert into public.record_tags(record_id,tag,tag_type,source,is_active)
      values(c.record_one,'cross-owner-tag','behavior','user',true);
    raise exception 'Non-owner tagged a record belonging to another user';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

insert into public.record_moderation_states
  (record_id,archive_id,owner_user_id,is_hidden,hidden_by,hidden_at,reason_code,last_request_id)
select hidden_record,public_archive,owner_id,true,owner_id,now(),'other_severe',gen_random_uuid()
from r03_community_fixture;

select set_config('request.jwt.claim.sub',(select viewer::text from r03_community_fixture),true);
select set_config('request.jwt.claim.role','authenticated',true);
set local role authenticated;
do $$
declare
  c r03_community_fixture%rowtype;
  result jsonb;
begin
  select * into c from r03_community_fixture;
  if public.admin_can_read_record(c.private_record)
     or public.admin_can_read_record(c.hidden_record)
     or exists(select 1 from public.records where id in (c.private_record,c.hidden_record))
     or exists(select 1 from public.archives where id=c.private_archive) then
    raise exception 'Unrelated registered user read another owner private or hidden data';
  end if;
  insert into public.archive_follows (archive_id,user_id) values (c.public_archive,c.viewer);
  if not exists(select 1 from public.archive_follows where archive_id=c.public_archive and user_id=c.viewer) then
    raise exception 'Free user cannot follow public project';
  end if;
  begin
    insert into public.archive_follows (archive_id,user_id) values (c.private_archive,c.viewer);
    raise exception 'Private project accepted an unrelated follower';
  exception when insufficient_privilege then null;
  end;
  insert into public.comments (id,record_id,user_id,content)
    values(c.comment_id,c.record_one,c.viewer,'Free comment');
  update public.comments set content='Edited Free comment' where id=c.comment_id;
  if not exists(select 1 from public.comments where id=c.comment_id and content='Edited Free comment') then
    raise exception 'Legitimate own comment edit was rejected';
  end if;
  begin
    update public.comments set record_id=c.record_two where id=c.comment_id;
    raise exception 'Comment reassignment to another visible record was allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.comments(record_id,user_id,content)
      values(c.private_record,c.viewer,'Private comment attempt');
    raise exception 'Private record accepted unrelated comment';
  exception when insufficient_privilege then null;
  end;
  result:=public.submit_support_submission('report','other_severe','Test report',null,'record',c.record_one::text,null);
  if coalesce((result->>'ok')::boolean,false) is not true then
    raise exception 'Registered Free report failed: %',result;
  end if;
  result:=public.submit_support_submission('report','other_severe','Hidden target',null,'record',c.hidden_record::text,null);
  if result->>'error' is distinct from 'target_unavailable' then
    raise exception 'Hidden record report not rejected: %',result;
  end if;
  result:=public.submit_support_submission('report','other_severe','Private target',null,'record',c.private_record::text,null);
  if result->>'error' is distinct from 'target_unavailable' then
    raise exception 'Private record report not rejected: %',result;
  end if;
end;
$$;
reset role;
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claim.role','anon',true);
set local role anon;
do $$
declare c r03_community_fixture%rowtype;
begin
  select * into c from r03_community_fixture;
  begin
    insert into public.archive_follows(archive_id,user_id) values(c.public_archive,c.owner_id);
    raise exception 'Visitor was allowed to follow';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.comments(record_id,user_id,content) values(c.record_one,c.owner_id,'Visitor');
    raise exception 'Visitor was allowed to comment';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.submit_support_submission('report','other_severe','Visitor',null,'record',c.record_one::text,null);
    raise exception 'Visitor was granted report RPC execute';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

-- PR127 + R03: real owner tag writes work on private records; identity and
-- system-generated tags are protected. Original Free can edit even over quota.
update public.profiles set storage_used=30000001 where id=(select owner_id from r03_community_fixture);
insert into public.record_tags(record_id,tag,tag_type,source,is_active)
select private_record,'r03-auto','behavior','system',true from r03_community_fixture;
select set_config('request.jwt.claim.sub',(select owner_id::text from r03_community_fixture),true);
select set_config('request.jwt.claim.role','authenticated',true);
set local role authenticated;
do $tag_checks$
declare c r03_community_fixture%rowtype;
begin
  select * into c from r03_community_fixture;
  if public.can_manage_existing_experience_card() then
    raise exception 'Original Free received downgraded Experience Card lifecycle rights';
  end if;
  insert into public.record_tags(record_id,tag,tag_type,source,is_active)
    values(c.private_record,'r03-user','behavior','user',true);
  update public.record_tags set is_active=false where record_id=c.private_record and tag='r03-user';
  insert into public.record_tags(record_id,tag,tag_type,source,is_active)
    values(c.private_record,'r03-user','behavior','user',true)
    on conflict(record_id,tag,tag_type) do update set is_active=true,source=excluded.source;
  if not exists(select 1 from public.record_tags where record_id=c.private_record and tag='r03-user' and is_active) then
    raise exception 'Original Free lost tag reactivation rights';
  end if;
  update public.record_tags set is_active=false where record_id=c.private_record and tag='r03-auto';
  if not exists(select 1 from public.record_tags where record_id=c.private_record and tag='r03-auto' and is_active) then
    raise exception 'Free owner changed system-created tag';
  end if;
  begin
    insert into public.record_tags(record_id,tag,tag_type,source,is_active)
      values(c.private_record,'r03-fake','behavior','system',true);
    raise exception 'Free owner forged a system tag';
  exception when insufficient_privilege then null;
  end;
end;
$tag_checks$;
reset role;
select set_config('request.jwt.claim.sub',(select viewer::text from r03_community_fixture),true);
set local role authenticated;
do $other_tag_checks$
declare c r03_community_fixture%rowtype;
begin
  select * into c from r03_community_fixture;
  begin
    insert into public.record_tags(record_id,tag,tag_type,source,is_active)
      values(c.record_one,'r03-other','behavior','user',true);
    raise exception 'Unrelated registered user edited another owner tag';
  exception when insufficient_privilege then null;
  end;
end;
$other_tag_checks$;
reset role;

-- Administrators may review eligible public content, but cannot inspect
-- private projects, private records, or owner-hidden records.
insert into public.app_admins(user_id)
select viewer from r03_community_fixture;
select set_config('request.jwt.claim.sub',(select viewer::text from r03_community_fixture),true);
select set_config('request.jwt.claim.role','authenticated',true);
set local role authenticated;
do $r03_admin$
declare
  c r03_community_fixture%rowtype;
  affected integer;
begin
  select * into c from r03_community_fixture;
  if public.can_access_record(c.private_record)
     or public.can_access_record(c.hidden_record)
     or public.admin_reviewable_record(c.private_record)
     or public.admin_reviewable_record(c.hidden_record)
     or (select count(*) from public.records where id in (c.private_record,c.hidden_record)) <> 0
     or exists(select 1 from public.archives where id=c.private_archive)
     or not public.can_access_record(c.record_one)
     or not public.admin_reviewable_record(c.record_one)
     or (select count(*) from public.records where id in (c.record_one,c.record_two)) <> 2 then
    raise exception 'Administrator private-data isolation or public review scope is incorrect';
  end if;
  begin
    update public.records set note='Forbidden administrator edit' where id=c.record_one;
    get diagnostics affected=row_count;
    if affected <> 0 then raise exception 'Administrator changed another owner record text'; end if;
  exception when insufficient_privilege then null;
  end;
  begin
    update public.archives set title='Forbidden administrator edit' where id=c.public_archive;
    get diagnostics affected=row_count;
    if affected <> 0 then raise exception 'Administrator changed another owner project'; end if;
  exception when insufficient_privilege then null;
  end;
end;
$r03_admin$;
reset role;
rollback;
