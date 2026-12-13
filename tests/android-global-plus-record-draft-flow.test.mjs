import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = (path) => readFileSync(path, "utf8");

test("global plus keeps the image entry and opens the existing record editor before project selection", () => {
  const shell = source("mobile-offline-src/main.tsx");
  const captureStart = shell.indexOf("async function acceptQuickAddImageFiles");
  const captureEnd = shell.indexOf("async function acceptQuickAddFiles", captureStart);
  assert.ok(captureStart >= 0 && captureEnd > captureStart);
  const capture = shell.slice(captureStart, captureEnd);
  assert.match(capture, /setScreen\(\{ kind: "quick-add-record" \}\)/);
  assert.doesNotMatch(capture, /setScreen\(\{ kind: "choose-project" \}\)/);

  const imageEntryStart = shell.indexOf('{screen.kind === "quick-add"');
  const draftEditorStart = shell.indexOf('{screen.kind === "quick-add-record"', imageEntryStart);
  assert.ok(imageEntryStart >= 0 && draftEditorStart > imageEntryStart);
  const imageEntry = shell.slice(imageEntryStart, draftEditorStart);
  assert.match(imageEntry, /onCapture=/);
  assert.match(imageEntry, /onAlbum=/);
  assert.match(imageEntry, /onSkip=\{skipQuickAddPhotos\}/);
});

test("the second step stores the complete form draft and only then opens project selection", () => {
  const shell = source("mobile-offline-src/main.tsx");
  const start = shell.indexOf('{screen.kind === "quick-add-record"');
  const end = shell.indexOf('{screen.kind === "new-project"', start);
  assert.ok(start >= 0 && end > start);
  const editor = shell.slice(start, end);
  assert.match(editor, /draftOnly/);
  assert.match(editor, /initialVisibility=\{quickAddDraft\.visibility \?\? "public"\}/);
  assert.match(editor, /initialCapturedAt=\{quickAddDraft\.capturedAt\}/);
  assert.match(editor, /onNext=\{\(draft\) => \{ setChooseProjectSelection\(null\); setQuickAddDraft\(draft\); setScreen\(\{ kind: "choose-project" \}\); \}\}/);

  const pickerStart = shell.indexOf('screen.kind === "choose-project" ?');
  const pickerEnd = shell.indexOf("ref={quickGallery}", pickerStart);
  assert.ok(pickerStart >= 0 && pickerEnd > pickerStart);
  const picker = shell.slice(pickerStart, pickerEnd);
  assert.match(picker, /setChooseProjectSelection\(\{ source: "cloud", id: item\.id \}\)/);
  assert.match(picker, /setChooseProjectSelection\(\{ source: "local", id: item\.id \}\)/);
  assert.match(picker, /disabled=\{!selectedChooseProject\}/);
  assert.match(picker, /selectedChooseProject\.open\(\)/);
  assert.doesNotMatch(picker, /onClick=\{item\.open\}/);
  assert.match(picker, /setQuickAddDraft\(null\); goList\(\)/);
  assert.ok(picker.includes('displayTitle: `${archive.title}${language === "zh" ? "（待上传）" : " (Pending upload)"}`'));
  assert.ok(picker.includes("placeholder={copy.title}"));
  assert.ok(shell.includes('title: "项目名称"'));

  const sortStart = shell.indexOf('sortSlot={<CategorySortControl portalMenu value={projectSort}');
  const sortEnd = shell.indexOf("activeCategory=", sortStart);
  const sortOptions = shell.slice(sortStart, sortEnd);
  assert.ok(sortOptions.indexOf('value: "name"') < sortOptions.indexOf('value: "pending"'));
  assert.match(sortOptions, /value: "pending", label: language === "zh" \? "待上传"/);

  const formStart = shell.indexOf("function RecordForm(");
  const formEnd = shell.indexOf("createRoot", formStart);
  assert.ok(formStart >= 0 && formEnd > formStart);
  const form = shell.slice(formStart, formEnd);
  assert.match(form, /if \(draftOnly\)/);
  assert.match(form, /onNext\?\.\(\{ files, capturedAt: imageCapturedAt, source: draftSource, note, timeMode, recordTime, customTime,/);
  assert.ok(form.indexOf("if (draftOnly)") < form.indexOf("await createLocalRecord"));
  assert.match(form, /draftOnly \? \(language === "zh" \? "下一步" : "Next"\)/);
});

test("offline cloud-project selection stages the same draft once, with private priority and no cycle", () => {
  const shell = source("mobile-offline-src/main.tsx");
  const recordStart = shell.indexOf('{screen.kind === "new-record"');
  const recordEnd = shell.indexOf('{screen.kind === "edit-record"', recordStart);
  assert.ok(recordStart >= 0 && recordEnd > recordStart);
  const offlineRecord = shell.slice(recordStart, recordEnd);
  assert.match(offlineRecord, /initialCycleId=\{quickAddDraft \? "" : undefined\}/);
  assert.match(offlineRecord, /autoSubmit=\{Boolean\(quickAddDraft\)\}/);
  assert.match(offlineRecord, /enforcePrivateProject=\{Boolean\(quickAddDraft\)\}/);
  assert.match(offlineRecord, /hideCycleSelection=\{Boolean\(quickAddDraft\)\}/);

  const form = shell.slice(shell.indexOf("function RecordForm("), shell.lastIndexOf("createRoot"));
  assert.match(form, /finalVisibility = enforcePrivateProject && !archive\.source_cloud_is_public \? "private" : visibility/);
  assert.match(form, /finalCycleId = enforcePrivateProject \? null : cycleId \|\| null/);
  assert.match(form, /autoSubmitStarted\.current/);
  assert.match(form, /archive\?\.cycle_enabled && !hideCycleSelection/);

  const capabilities = source("lib/android-creation-capabilities.ts");
  assert.match(shell, /const localSpaceEnabled = false/);
  assert.match(capabilities, /if \(localSpaceEnabled\) sources\.push\("local"\)/);
});

test("online cloud-project selection continues through the existing cloud composer without a cycle picker", () => {
  const shell = source("mobile-offline-src/main.tsx");
  assert.match(shell, /if \(quickAddDraft\) setDetailAddRecordRequest\(\(current\) => \(\{ archiveId: archive\.id, nonce:/);
  assert.match(shell, /autoSubmit=\{Boolean\(quickAddDraft && addRecordRequest\)\}/);
  assert.match(shell, /initialRecordTime=\{quickAddDraft\?\.recordTime\}/);
  assert.match(shell, /hideCycleSelection=\{Boolean\(quickAddDraft\)\} forceUnassignedCycle=\{Boolean\(quickAddDraft\)\}/);

  const cloudComposer = source("app/archive/[id]/AddRecord.tsx");
  assert.match(cloudComposer, /archiveIsPublic \? initialVisibility \?\? "public" : "private"/);
  assert.match(cloudComposer, /forceUnassignedCycle \? "" : undefined/);
  assert.match(cloudComposer, /!hideCycleSelection && publicationAccess && cycleOptions/);
  assert.match(cloudComposer, /autoSubmitStartedRef\.current = true/);
  assert.match(cloudComposer, /void handleAdd\(\)/);

  const newProjectStart = shell.indexOf('{screen.kind === "new-project"');
  const newProjectEnd = shell.indexOf('{screen.kind === "detail"', newProjectStart);
  assert.ok(newProjectStart >= 0 && newProjectEnd > newProjectStart);
  const newProjectFlow = shell.slice(newProjectStart, newProjectEnd);
  assert.match(newProjectFlow, /if \(quickAddDraft\)[\s\S]*?setScreen\(\{ kind: "new-record", archiveId: archive.id \}\)/);
  assert.match(newProjectFlow, /if \(quickAddDraft\) setDetailAddRecordRequest/);
  assert.match(newProjectFlow, /setScreen\(\{ kind: "cloud-detail", archiveId: id \}\)/);
});
