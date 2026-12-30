import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { buildSync } from "esbuild";

const validationSource = fileURLToPath(new URL("../lib/video-card-validation.ts", import.meta.url));
const bundle = buildSync({
  entryPoints: [validationSource],
  bundle: true,
  platform: "node",
  format: "cjs",
  write: false,
});
const validationModule = { exports: {} };
new Function("module", "exports", bundle.outputFiles[0].text)(validationModule, validationModule.exports);
const { normalizeSupportedVideoUrl, getVideoPlatformLabel } = validationModule.exports;

const migration = readFileSync(new URL("../supabase/migrations/20261128090000_add_video_cards.sql", import.meta.url), "utf8");
const videoCardsLibrary = readFileSync(new URL("../lib/video-cards.ts", import.meta.url), "utf8");
const editor = readFileSync(new URL("../components/video-card/VideoCardEditor.tsx", import.meta.url), "utf8");
const myCardsPage = readFileSync(new URL("../app/video-cards/page.tsx", import.meta.url), "utf8") + readFileSync(new URL("../components/video-card/MyVideoCardsContent.tsx", import.meta.url), "utf8");
const userRoute = readFileSync(new URL("../app/user/[id]/page.tsx", import.meta.url), "utf8");
const userPage = readFileSync(new URL("../components/user-space/UserSpaceContent.tsx", import.meta.url), "utf8");
const androidShell = readFileSync(new URL("../mobile-offline-src/main.tsx", import.meta.url), "utf8");
const publicGallery = readFileSync(new URL("../components/video-card/PublicVideoCardGallery.tsx", import.meta.url), "utf8");
const experiencePage = readFileSync(new URL("../app/experience/page.tsx", import.meta.url), "utf8");
const archivePage = readFileSync(new URL("../app/archive/page.tsx", import.meta.url), "utf8");
const discoverPage = readFileSync(new URL("../app/discover/search/page.tsx", import.meta.url), "utf8");

test("video URL validation accepts YouTube and Bilibili links only", () => {
  for (const url of [
    "https://www.youtube.com/watch?v=video-id",
    "https://m.youtube.com/watch?v=video-id",
    "https://youtu.be/video-id",
    "https://www.bilibili.com/video/BV123456",
    "https://m.bilibili.com/video/BV123456",
    "https://b23.tv/short-code",
  ]) {
    assert.ok(normalizeSupportedVideoUrl(url), url);
  }
  assert.equal(normalizeSupportedVideoUrl("【央视力荐-专为儿童拍的100部高分纪录片-哔哩哔哩】 https://bili2233.cn/hgnESyJ"), "https://bili2233.cn/hgnESyJ");
  assert.equal(normalizeSupportedVideoUrl("https://bili2233.cn.example.com/hgnESyJ"), null);
  assert.equal(getVideoPlatformLabel("https://youtu.be/video-id"), "YouTube");
  assert.equal(getVideoPlatformLabel("https://www.bilibili.com/video/BV123456"), "哔哩哔哩");
});

test("video URL validation rejects lookalike domains, credentials, ports and non-web schemes", () => {
  for (const url of [
    "https://youtube.com.evil.example/watch?v=1",
    "https://evil-youtube.com/watch?v=1",
    "https://evil.youtube.com/watch?v=1",
    "https://player.bilibili.com/video/BV1",
    "https://youtube.com/@channel",
    "https://youtube.com/watch",
    "http://youtube.com/watch?v=1",
    "https://bilibili.example/video/BV1",
    "https://user:pass@youtube.com/watch?v=1",
    "https://youtube.com:8443/watch?v=1",
    "ftp://youtube.com/video",
    "javascript:alert(1)",
    "https://youtube.com/",
    "not a url",
  ]) {
    assert.equal(normalizeSupportedVideoUrl(url), null, url);
  }
});

test("video-card creation is Plus-gated server-side and private by default", () => {
  assert.match(migration, /private\.has_active_plus\(v_user_id\)/);
  assert.match(migration, /visibility text not null default 'private'/);
  assert.match(migration, /create policy video_cards_select_owner_or_public/);
  assert.match(migration, /user_id = \(select auth\.uid\(\)\)\s+or visibility = 'public'/);
  assert.match(migration, /revoke all on table public\.video_cards\s+from public, anon, authenticated/);
  assert.match(migration, /grant update, delete on table public\.video_cards\s+to authenticated/);
  assert.match(migration, /grant execute on function public\.create_video_card/);
});

test("video-card categories are flat, All is reserved, and deleting a category preserves cards", () => {
  assert.match(migration, /btrim\(name\) <> '全部'/);
  assert.match(migration, /lower\(btrim\(name\)\) <> 'all'/);
  assert.match(migration, /category_id uuid references public\.video_card_categories\(id\) on delete set null/);
  assert.match(myCardsPage, /cards\.filter\(card => \(categoryFilter === "all" \|\| card\.category_id === categoryFilter\)/);
  assert.match(myCardsPage, /searchQuery/);
  assert.match(myCardsPage, /role="menuitemradio"/);
  assert.match(myCardsPage, /assignVideoCardCategory\(cardId, userId, categoryId\)/);
  assert.match(myCardsPage, /删除分类不会删除媒体条目/);
});

test("personal video-card categories are private and never exposed in public galleries", () => {
  assert.ok(migration.includes("create policy video_card_categories_select_owner"));
  assert.ok(migration.includes("using (user_id = (select auth.uid()))"));
  assert.match(migration, /grant select on table public\.video_card_categories\s+to authenticated;/);
  assert.doesNotMatch(migration, /grant select on table public\.video_card_categories\s+to anon/);
  const publicSelect = videoCardsLibrary.split("const VIDEO_CARD_PUBLIC_SELECT =")[1]?.split(";")[0] || "";
  assert.ok(publicSelect);
  assert.ok(!publicSelect.includes("category_id"));
  assert.ok(!publicSelect.includes("video_card_categories"));
  assert.ok(videoCardsLibrary.includes(".select(VIDEO_CARD_PUBLIC_SELECT)"));
  assert.ok(!publicGallery.includes("item.category"));
});

test("video cards are external links only; no in-app player or upload control is introduced", () => {
  assert.match(editor, /Only external links are saved. Videos are not uploaded, hosted or downloaded/);
  assert.match(editor, /video_card_plus_required/);
  assert.match(editor, /sourceType === "quoted"/);
  assert.match(editor, /visibility/);
  assert.doesNotMatch(editor, /<iframe\b|<video\b|type="file"/i);
  assert.match(publicGallery, /target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(publicGallery, /<iframe\b|<video\b|type="file"/i);
});

test("video cards have a My Space entry and an author-only public gallery, never a global feed", () => {
  assert.match(userRoute, /<UserSpaceContent key=\{id\} userId=\{id\}/);
  assert.match(userPage, /loadPublicVideoCards\(userId\)/);
  assert.match(userPage, /publicVideos\?\.owner === userId/);
  assert.match(videoCardsLibrary, /loadPublicVideoCards\(authorId: string\)/);
  assert.match(videoCardsLibrary, /\.eq\("user_id", authorId\)\s*\.eq\("visibility", "public"\)/);
  const nav = readFileSync(new URL("../components/archive-ui/PersonalSpaceSectionNav.tsx", import.meta.url), "utf8");
  assert.match(archivePage, /<PersonalSpaceSectionNav active="projects"/);
  assert.match(androidShell, /<PersonalSpaceSectionNav/);
  assert.match(nav, /href: "\/archive"[\s\S]*href: "\/experience-cards"[\s\S]*href: "\/video-cards"[\s\S]*href="\/discover\/search"/);
  assert.match(userPage, /\["info","projects","experience","videos"\]/);
  assert.match(userPage, /authorCards\?\.owner === userId && authorCards.viewer === viewerId/);
  assert.match(archivePage, /videoCardCount/);
  assert.match(androidShell, /applyShellPath\("\/video-cards"\)/);
  assert.match(androidShell, /<MyVideoCardsContent/);
  assert.match(androidShell, /<VideoCardEditorContent/);
  assert.doesNotMatch(experiencePage, /video_cards|loadPublicVideoCards|PublicVideoCardGallery|contentTab === "videos"/);
  assert.doesNotMatch(discoverPage, /video_cards|loadPublicVideoCards|VideoCard/);
});

test("web My Space moves new project into the section row and opens the existing new-project page", () => {
  const nav = readFileSync(new URL("../components/archive-ui/PersonalSpaceSectionNav.tsx", import.meta.url), "utf8");
  assert.match(nav, /createProjectSlot\?: ReactNode/);
  assert.match(nav, /createProjectSlot \? "repeat\(3, minmax\(0, 1fr\)\) 120px 36px"/);
  assert.ok(nav.indexOf("{createProjectSlot ? <span") < nav.indexOf("onSearch ? <button"));
  assert.match(archivePage, /personalSpaceDesktopCreateProjectStyle/);
  assert.match(archivePage, /createProjectSlot=\{!Capacitor\.isNativePlatform\(\) && !isMobileViewport \? <Link href=\{mobileCreateHref\}/);
  assert.match(archivePage, /showCreateToolbar=\{Capacitor\.isNativePlatform\(\) && !isMobileViewport\}/);
  assert.match(archivePage, /notificationSlot=\{<><MobileNotificationLink \/>\{Capacitor\.isNativePlatform\(\) \|\| isMobileViewport \?/);
});

test("web media library appends a Plus-gated dashed create-media card without changing the app action", () => {
  assert.match(myCardsPage, /createMediaCard: english \? "Add media card" : "新建媒体卡"/);
  assert.match(myCardsPage, /!mobileMode && membershipReady && isPlus/);
  assert.match(myCardsPage, /data-create-media-card="true"/);
  assert.match(myCardsPage, /filteredCards\.map\(\(card\) => \{[\s\S]*data-create-media-card/);
  assert.match(myCardsPage, /mobileMode \? <Link href="\/video-cards\/new"/);
  assert.match(myCardsPage, /borderStyle: "dashed"/);
});
