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
