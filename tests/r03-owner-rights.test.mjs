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
