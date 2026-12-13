import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read=p=>readFileSync(p,"utf8");
test("R03 over-capacity visibility is independent of new cloud content permission",()=>{
  const web=read("app/archive/[id]/page.tsx"),android=read("components/archive-ui/CloudArchiveDetailController.tsx");
  const fields=read("components/archive-detail/ArchiveOwnerSettingsFields.tsx"),card=read("components/archive-detail/ArchiveRecordCard.tsx");
  assert.match(web,/canToggleVisibility: isOwner,/);
  assert.doesNotMatch(web,/nextValue && !requireCloudWriteAccess/);
  assert.doesNotMatch(web,/nextVisibility !== "private" && !requireCloudWriteAccess/);
  assert.match(android,/canToggleVisibility: true/);
  assert.match(android,/onToggleArchiveVisibility=\{\(\) => void change\([\s\S]*?\}, false\)\}/);
  assert.match(android,/onVisibilityChange=\{\(recordId, visibility\) => change\([\s\S]*?\}, false\)\}/);
  assert.match(fields,/showVisibility && canToggleVisibility/);
  assert.doesNotMatch(fields,/label: copy.public_discover, disabled: !canWrite/);
  assert.doesNotMatch(card,/!readOnly \|\| visibility === "public"/);
});
test("experience creation and editor use Plus identity, not available capacity",()=>{
  const web=read("app/archive/[id]/page.tsx"),android=read("components/archive-ui/CloudArchiveDetailController.tsx");
  const editor=read("components/experience-card/ExperienceCardEditor.tsx");
  assert.match(web,/canCreate=\{isOwner && hasActivePlus\(ownerMembership\)\}/);
  assert.match(android,/setCanCreateExperience\(hasActivePlus\(entitlement\)\)/);
  assert.match(editor,/const canPersist =\s*Boolean\(archive\) &&\s*hasActivePlus\(membership\)/);
  assert.match(editor,/if \(!hasActivePlus\(membership\)\) \{/);
  assert.doesNotMatch(editor,/Boolean\(cardId\) \|\| hasActivePlus/);
});
test("retired trial expiry cannot initiate deletion or stale trial notices",()=>{
  const sql=read("supabase/migrations/20261202090001_r03_5_permission_enforcement.sql");
  const fn=sql.slice(sql.lastIndexOf("create or replace function public.process_cloud_trial_lifecycle("));
  assert.match(fn,/'cleanup_started',0/);
  assert.match(fn,/'notifications_created',0/);
  assert.doesNotMatch(fn,/request_delete_|delete from|update private\.cloud_trial_claims/i);
  assert.match(fn,/grant execute on function public.process_cloud_trial_lifecycle\(integer\) to service_role/);
});

test("PRJ-12/14: existing record edits are independent of uploads and help on both clients",()=>{
  const web=read("app/archive/[id]/page.tsx"),android=read("components/archive-ui/CloudArchiveDetailController.tsx");
  const card=read("components/archive-detail/ArchiveRecordCard.tsx");
  for(const client of [web,android]) assert.match(client,/rpc\("can_edit_own_cloud_record"\)/);
  assert.match(web,/cloudRecordEditable=\{canEditExistingRecord\}/);
  assert.match(android,/cloudRecordEditable=\{canEditExistingRecord && hasRecordEditAccess\(\)\}/);
  assert.match(android,/recordEditProof\.current = \{ authority, epoch, allowed: editable \}/);
  assert.match(android,/requiresCloudWrite === "record-edit" && !hasRecordEditAccess\(\)/);
  assert.match(card,/mode === "owner" && \(isLocalMode \|\| cloudRecordEditable\)/);
  assert.match(card,/const canUploadOrHelp = mode === "owner" && !isLocalMode && cloudWritable/);
  assert.match(card,/if \(!canUploadOrHelp \|\| !nextFiles\.length/);
  assert.match(card,/canChangeHelp=\{canUploadOrHelp\}/);
  assert.match(card,/\{canForwardToMarket \? \(/);
});

test("VID-03/08: video card editing is Plus-only and visibility is a separate owner operation",()=>{
  const editor=read("components/video-card/VideoCardEditor.tsx");
  const list=read("components/video-card/MyVideoCardsContent.tsx");
  const api=read("lib/video-cards.ts");
  assert.match(editor,/membership\?\.user_id === user\.id && hasActivePlus\(membership\)/);
  assert.match(editor,/if \(!userId \|\| !isPlus \|\| !membershipReady \|\| saving\)/);
  assert.match(editor,/membership\?\.user_id !== userId \|\| !hasActivePlus\(membership\)/);
  assert.match(editor,/if \(!isPlus\) \{/);
  assert.match(list,/\{membershipReady && isPlus \? <>[\s\S]*?copy\.edit[\s\S]*?<\/\> : null\}/);
  assert.match(list,/await setVideoCardVisibility\(card\.id, userId, card\.visibility === "public" \? "private" : "public"\)/);
  assert.match(api,/function setVideoCardVisibility[\s\S]*?\.update\(\{ visibility \}\)[\s\S]*?\.eq\("id", cardId\)\.eq\("user_id", userId\)/);
});

test("local transfer reuses active owner-bound reservation and never overwrites or deletes staged bytes",()=>{
  const sync=read("lib/local-to-cloud-sync.ts");
  const sql=read("supabase/migrations/20261202090001_r03_5_permission_enforcement.sql");
  const helper=sync.slice(sync.indexOf("async function stageLocalTransferObject("),sync.indexOf("export async function uploadLocalImageToCloud("));
  assert.match(helper,/await supabase.auth.getUser\(\)/);
  assert.match(helper,/\[400, 404\]\.includes\(code\).*not.found/);
  assert.match(helper,/aa\.every\(\(byte,index\) => byte === bb\[index\]\)/);
  assert.match(helper,/if \(await state\(\) === "present"\) return;/);
  assert.match(helper,/upsert:false/);
  assert.doesNotMatch(helper,/\.remove\(/);
  assert.match(sync,/rpc\("get_my_r03_record_photo_reservation"/);
  assert.match(sync,/reservationId: priorReservation\?\.reservation_id/);
  assert.match(sync,/cleanupAllowed = false;\s*await stageLocalTransferObject/);
  assert.match(sql,/r.owner_user_id=\(select auth.uid\(\)\) and r.target_type='media'/);
  assert.match(sql,/rp.object_path=p_path and rp.reserved_bytes=p_bytes/);
  assert.match(sql,/tp.object_path=p_thumb_path and tp.reserved_bytes=p_thumb_bytes/);
  assert.match(sql,/not exists \(select 1 from storage.objects o where o.bucket_id='media' and o.name=p_object_name\)/);
});

test("R03 community permissions preserve registered interactions and guard target identity",()=>{
  const sql=read("supabase/migrations/20261202090001_r03_5_permission_enforcement.sql");
  const section=sql.slice(sql.indexOf("-- R03 community access is independent"));
  assert.match(section,/alter policy "archive follows allow insert own"[\s\S]*?auth\.uid\(\)\) = user_id[\s\S]*?a\.is_public is true[\s\S]*?a\.trashed_at is null and a\.trash_entry_id is null/);
  assert.match(section,/alter policy "archive follows allow read"[\s\S]*?auth\.uid\(\)\) = user_id[\s\S]*?a\.is_public is true/);
  assert.match(section,/alter policy comments_update_own[\s\S]*?using \(\(select auth\.uid\(\)\) = user_id and public\.can_access_record\(record_id\)\)[\s\S]*?with check \(\(select auth\.uid\(\)\) = user_id and public\.can_access_record\(record_id\)\)/);
  assert.match(section,/comment_identity_immutable/);
  for(const table of ["comments","experience_card_comments","market_comments"]) {
    assert.ok(section.includes("create trigger r03_comment_identity before update on public."+table));
  }
  assert.match(section,/where r\.id = v_target_id::uuid\s+and public\.is_record_effectively_public\(r\.id\)/);
  assert.match(section,/grant execute on function public\.submit_support_submission\(text,text,text,text,text,text,text\)\s+to authenticated,service_role/);
  assert.doesNotMatch(section,/has_active_cloud_access|is_user_membership_active|has_active_plus/);
});

test("R03 existing-card lifecycle rights distinguish paid history from original Free",()=>{
  const migration=read("supabase/migrations/20261202120000_allow_downgraded_experience_card_lifecycle.sql");
  const detail=read("app/experience-cards/[id]/page.tsx");
  const list=read("components/experience-card/MyExperienceCardsContent.tsx");
  const projectList=read("components/archive-detail/ArchiveExperienceCards.tsx");
  assert.match(migration,/create or replace function public\.can_manage_existing_experience_card\(\)/);
  assert.match(migration,/public\.is_user_membership_active/);
  assert.match(migration,/public\.membership_payments mp[\s\S]*?mp\.status = 'confirmed'/);
  for(const fn of ["publish_experience_card","unpublish_experience_card","delete_experience_card"]) {
    const start=migration.indexOf("create or replace function public."+fn);
    const end=migration.indexOf("$$;",start);
    assert.ok(start>=0 && end>start,fn+" function exists");
    assert.match(migration.slice(start,end),/can_manage_existing_experience_card/);
  }
  for(const file of [detail,list,projectList]) assert.match(file,/can_manage_existing_experience_card/);
});

test("R02 existing Experience Card MP4 can regenerate after a source record is deleted when remaining images are available",()=>{
  const panel=read("components/experience-card/ExperienceCardVideoPanel.tsx");
  const renderer=read("lib/experience-card-video.ts");
  const docs=read("docs/experience-cards.md");
  const panelGeneration=panel.slice(panel.indexOf("async function handleGenerate("),panel.indexOf("function handleStop("));
  const rendererGeneration=renderer.slice(renderer.indexOf("export async function generateExperienceCardMp4("));
  assert.doesNotMatch(panelGeneration,/!detail\.sourceIsComplete/);
  assert.doesNotMatch(rendererGeneration,/!options\.detail\.sourceIsComplete/);
  for(const code of [panelGeneration,rendererGeneration]) {
    assert.match(code,/scenes\.length === 0/);
    assert.match(code,/scenes\.some\(scene => scene\.imageUrl && !images\.has\(scene\.imageUrl\)\)/);
  }
  assert.match(docs,/原始来源记录删除后，仍允许使用已有经验卡生成／重新生成 MP4/);
});
test("Free record-tag RLS permits only owner-authored behavior tags and preserves downgrade delete-only access",()=>{
  const migration=read("supabase/migrations/20261202113000_reconcile_record_tag_integrity.sql");
  const community=read("supabase/tests/r03_community_access_dynamic.sql");
  const cards=read("supabase/tests/experience_cards_dynamic.sql");
  for(const policy of ["record_tags_insert_own_record","record_tags_update_own_record"]) {
    const start=migration.indexOf("alter policy "+policy);
    assert.ok(start>=0,policy+" is reconciled");
  }
  assert.match(migration,/public\.can_edit_own_cloud_record\(\)/);
  assert.match(migration,/tag_type = 'behavior' and source = 'user'/);
  assert.match(migration,/r\.trashed_at is null and r\.trash_entry_id is null/);
  assert.match(migration,/a\.trashed_at is null and a\.trash_entry_id is null/);
  assert.match(community,/free-public-tag/);
  assert.match(community,/free-private-tag/);
  assert.match(community,/cross-owner-tag/);
  assert.match(community,/forged-system-tag/);
  assert.match(cards,/overquota-tag-denied/);
  assert.match(cards,/historical-paid-tag/);
});