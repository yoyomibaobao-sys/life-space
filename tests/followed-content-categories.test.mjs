import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../supabase/migrations/20261128100000_add_followed_content_categories.sql", import.meta.url), "utf8");
const helper = readFileSync(new URL("../lib/followed-content-categories.ts", import.meta.url), "utf8");
const controls = readFileSync(new URL("../components/follow/FollowedCategoryControls.tsx", import.meta.url), "utf8");
const flatRail = readFileSync(new URL("../components/archive-ui/FlatCategoryRail.tsx", import.meta.url), "utf8");
const taxonomyPanel = readFileSync(new URL("../components/archive-ui/ArchiveTaxonomyPanel.tsx", import.meta.url), "utf8");
const followPage = readFileSync(new URL("../app/follow/page.tsx", import.meta.url), "utf8");
const videoMigration = readFileSync(new URL("../supabase/migrations/20261210050000_followed_video_categories.sql", import.meta.url), "utf8");

test("followed media has its own category rail, assignment and owner-checked follow scope", () => {
  assert.match(helper, /"records" \| "experience_cards" \| "video_cards"/);
  assert.match(followPage, /resourceKind === "videos" \? \([\s\S]*?<FollowedCategoryControls userId=\{currentUserId\} scope="video_cards"/);
  assert.match(followPage, /selectedVideoCategoryId === "all" \|\| followedCategoryAssignments\[followedContentCategoryKey\("video_cards", item.id\)\]/);
  assert.match(followPage, /assignFollowedCategory\("video_cards", item.id, categoryId\)/);
  assert.equal((videoMigration.match(/from public\.video_card_follows vf/g) || []).length, 2);
  assert.equal((videoMigration.match(/vf\.user_id = \(select auth\.uid\(\)\) and vf\.card_id = item_id/g) || []).length, 2);
  assert.equal((videoMigration.match(/c\.scope = followed_content_category_assignments\.scope/g) || []).length, 2);
});

test("followed categories are owner- and list-scope-specific with one category per item", () => {
  assert.match(migration, /scope text not null check \(scope in \('records', 'experience_cards'\)\)/);
  assert.match(migration, /primary key \(user_id, scope, item_id\)/);
  assert.match(migration, /user_id = \(select auth\.uid\(\)\)/);
  assert.match(migration, /archive_follows/);
  assert.match(migration, /experience_card_bookmarks/);
  assert.match(migration, /on delete cascade/i);
  assert.doesNotMatch(migration, /references public\.(archives|experience_cards)\(/);
});

test("deleting a category removes only its assignment metadata, not followed content", () => {
  assert.match(migration, /category_id uuid not null references public\.followed_content_categories\(id\) on delete cascade/i);
  assert.match(helper, /deleteFollowedContentCategory/);
  assert.match(helper, /followed_content_categories/);
  assert.doesNotMatch(helper, /from\("archive_follows"\)\.delete|from\("experience_card_bookmarks"\)\.delete/);
});

test("All is fixed, custom category rail scrolls horizontally, and items can be unclassified", () => {
  assert.match(controls, /<FlatCategoryRail/);
  assert.match(flatRail, /selected === "all" \? null : selected/);
  assert.match(flatRail, /showCategoryRow=\{false\} showGroupRow=\{false\}/);
  assert.match(taxonomyPanel, /overflowX: compact \? "auto"/);
  assert.match(taxonomyPanel, /onCreateFlatCategory\(nextName\)/);
  assert.match(controls, /Unclassified|未分类/);
  assert.match(controls, /aria-checked=\{!selectedCategoryId\}/);
  assert.match(followPage, /FollowedCategoryControls/);
  assert.match(followPage, /FollowedCategoryAssignmentMenu/);
  assert.match(followPage, /isMobileViewport \? \([\s\S]*?scope === "records"/);
  assert.ok(followPage.includes("categoryAction={item => <FollowedCategoryAssignmentMenu"));
  assert.ok(followPage.includes("actions={<FollowedCategoryAssignmentMenu"));
  assert.match(controls, /event\.stopPropagation\(\)/);
  assert.match(controls, /data-no-card-nav="true"/);
  assert.match(controls, /onPointerDown=\{\(event\) => event\.stopPropagation\(\)\}/);
});
