import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(new URL("../supabase/migrations/20261128110000_sync_archive_help_status_from_records.sql", import.meta.url), "utf8");
const archivePage = readFileSync(new URL("../app/archive/page.tsx", import.meta.url), "utf8");

test("project help summary derives from non-trashed record statuses", () => {
  assert.match(migration, /bool_or\(r\.status_tag = 'help'\)/);
  assert.match(migration, /bool_or\(r\.status_tag = 'resolved'\)/);
  assert.match(migration, /r\.trashed_at is null/);
  assert.match(migration, /when v_status = 'open'/);
  assert.match(migration, /when v_status = 'resolved'/);
  assert.match(migration, /else 'none'/);
});

test("record status, trash, restore, archive moves and deletion refresh project summary", () => {
  assert.match(migration, /after insert or delete or update of status_tag, trashed_at, archive_id/i);
  assert.match(migration, /old\.archive_id is distinct from new\.archive_id/i);
  assert.match(migration, /refresh_archive_help_status_from_records\(old\.archive_id\)/i);
  assert.match(migration, /refresh_archive_help_status_from_records\(new\.archive_id\)/i);
});

test("project cards only show the derived summary and do not expose help status mutation", () => {
  assert.doesNotMatch(archivePage, /updateProjectHelpStatusFromRecords|updateArchiveHelpStatus|onSetArchiveHelpStatus|onSetRecordHelpStatus/);
  const card = readFileSync(new URL("../components/archive/ArchiveCard.tsx", import.meta.url), "utf8");
  const actions = readFileSync(new URL("../components/archive/MobileArchiveActions.tsx", import.meta.url), "utf8");
  const shell = readFileSync(new URL("../mobile-offline-src/main.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(card, /onSetHelpStatus|onSetRecordHelpStatus|onSetArchiveHelpStatus/);
  assert.doesNotMatch(actions, /onSetHelpStatus|mark_resolved|cancel_help/);
  assert.doesNotMatch(shell, /helpStatusConfirm|updateHelpStatus\s*=/);
  assert.doesNotMatch(archivePage, /from\("archives"\)[\s\S]*?\.update\(\{\s*help_status/);
});
