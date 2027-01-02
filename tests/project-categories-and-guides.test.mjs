import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function source(path) {
  return readFile(new URL(`../${path}`, import.meta.url), "utf8");
}

test("cloud and local project category depths remain independent", async () => {
  const [migration, optimization, settings, page, view] = await Promise.all([
    source("supabase/migrations/20260829034713_add_archive_category_settings.sql"),
    source("supabase/migrations/20260829034846_optimize_archive_category_guide_policies.sql"),
    source("lib/archive-category-settings.ts"),
    source("app/profile/project-categories/page.tsx"),
    source("components/profile/ProjectCategorySettingsView.tsx"),
  ]);

  assert.match(migration, /create table if not exists public\.archive_category_settings/);
  assert.match(migration, /max_depth between 1 and 3/);
  assert.match(migration, /enable row level security/);
  assert.match(migration, /grant select on table public\.archive_category_settings to anon/);
  assert.match(migration, /grant select, insert, update, delete on table public\.archive_category_settings to authenticated/);
  assert.match(migration, /for update[\s\S]*?using \(auth\.uid\(\) = user_id\)[\s\S]*?with check \(auth\.uid\(\) = user_id\)/);
  assert.match(optimization, /using \(\(select auth\.uid\(\)\) = user_id\)/);
  assert.match(settings, /LOCAL_SETTINGS_PREFIX/);
  assert.match(settings, /getCloudArchiveCategoryDepths/);
  assert.match(settings, /saveCloudArchiveCategoryDepths/);
  assert.match(page, /<ProjectCategorySettingsView/);
  assert.match(page, /saveLocalArchiveCategoryDepths/);
  assert.match(view, /\(\["cloud", "local"\] as const\)\.map/);
  assert.match(view, /depth >= 2/);
  assert.match(view, /depth >= 3/);
});

test("public related guides are explicit-grant, RLS-protected, and admin reviewed", async () => {
  const [migration, optimization, guidePage, adminPage, candidates] = await Promise.all([
    source("supabase/migrations/20260829034732_add_public_guide_candidates.sql"),
    source("supabase/migrations/20260829034846_optimize_archive_category_guide_policies.sql"),
    source("app/plant/page.tsx"),
    source("app/admin/guides/page.tsx"),
    source("lib/system-name-candidates.ts"),
  ]);

  for (const table of ["guide_entries", "guide_candidates", "guide_candidate_usages"]) {
    assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`));
  }
  assert.match(migration, /grant select on table public\.guide_entries to anon, authenticated/);
  assert.match(migration, /grant select on table public\.guide_candidates to authenticated/);
  assert.match(migration, /grant select on table public\.guide_candidate_usages to authenticated/);
  assert.match(migration, /guide entries public read/);
  assert.match(migration, /guide candidates involved user read/);
  assert.match(migration, /status = 'pending_review'/);
  assert.match(migration, /distinct_user_count[\s\S]*?review_threshold/);
  assert.match(migration, /guide_candidate_usages_refresh_counts/);
  assert.match(migration, /after insert or update of candidate_id or delete/);
  assert.match(migration, /if not public\.is_app_admin\(auth\.uid\(\)\)/);
  assert.match(migration, /if not public\.is_app_admin\(v_admin_id\)/);
  assert.match(migration, /revoke all on function public\.track_archive_guide_usage\(\) from public, anon, authenticated/);
  assert.match(migration, /revoke all on function public\.list_pending_guide_candidates\(\) from public, anon/);
  assert.match(migration, /grant execute on function public\.list_pending_guide_candidates\(\) to authenticated/);
  assert.doesNotMatch(migration, /user_metadata|raw_user_meta_data|auth\.role\(\)/);
  assert.match(optimization, /guide_candidates_created_by_idx/);
  assert.match(optimization, /guide_entries_approved_by_idx/);
  assert.match(optimization, /select public\.is_app_admin\(\(select auth\.uid\(\)\)\)/);
  assert.match(guidePage, /\.from\("guide_entries"\)/);
  assert.match(guidePage, /<GuideCategoryTabs/);
  assert.match(await source("components/plant/GuideCategoryTabs.tsx"), /archiveCategoryOptions\.map/);
  assert.match(adminPage, /list_pending_guide_candidates/);
  assert.match(adminPage, /reviewGuideCandidate\(supabase, row\.id, decision, note\)/);
  const reviewHelper = await source("lib/guide-candidate-review.ts");
  assert.match(reviewHelper, /client\.rpc\("review_guide_candidate"/);
  assert.match(reviewHelper, /\.from\("guide_candidates"\)/);
  assert.match(reviewHelper, /row\?\.id !== candidateId \|\| row\.status !== expected/);
  assert.match(reviewHelper, /if \(readError[\s\S]*review: null/);
  assert.match(candidates, /\.from\("guide_entries"\)/);
});

test("public guide library has sections, reusable content, and openable details", async () => {
  const [migration, indexPage, detailPage, guideLibrary, candidates, newProject, guideGenerator] = await Promise.all([
    source("supabase/migrations/20260829054053_expand_public_guide_library.sql"),
    source("app/plant/page.tsx"),
    source("components/plant-detail/GuideDetailView.tsx"),
    source("lib/public-guide-library.ts"),
    source("lib/system-name-candidates.ts"),
    source("app/archive/new/page.tsx"),
    source("scripts/guide-full/generator.ts"),
  ]);

  assert.match(migration, /create table if not exists public\.guide_sections/);
  assert.match(migration, /alter table public\.guide_sections enable row level security/);
  assert.match(migration, /grant select on table public\.guide_sections to anon, authenticated/);
  assert.match(migration, /grant insert, update, delete on table public\.guide_sections to authenticated/);
  assert.match(migration, /guide sections public read/);
  assert.match(migration, /using \(is_active = true\)/);
  assert.match(migration, /guide entries authenticated read/);
  assert.match(migration, /is_active = true[\s\S]*?or public\.is_app_admin/);
  assert.match(migration, /public\.is_app_admin\(\(select auth\.uid\(\)\)\)/);
  assert.match(migration, /add column if not exists content_template/);
  assert.match(migration, /add column if not exists content jsonb/);
  assert.match(migration, /'土壤与堆肥'/);
  assert.match(migration, /'农法与技能'/);
  assert.match(migration, /'嫁接'/);
  assert.match(migration, /'水草'/);
  assert.match(migration, /'梅子蜜'/);
  assert.match(migration, /on conflict \(category, normalized_name\)/);
  assert.match(indexPage, /guide_sections/);
  assert.match(indexPage, /\/plant\/guide\/\$\{entry\.id\}/);
  assert.match(detailPage, /get_member_guide_content/);
  assert.match(detailPage, /system_name=\$\{encodeURIComponent\(displayEntry\.name\)\}/);
  assert.match(guideGenerator, /aquatic_plant/);
  assert.match(guideGenerator, /food_ferment/);
  assert.match(candidates, /\.eq\("is_active", true\)/);
  assert.match(newProject, /searchParams\.get\("system_name"\)/);
});

test("web new project defaults to plant guide inference and requires a complete planting region", async () => {
  const [newProject, mobileProject] = await Promise.all([
    source("app/archive/new/page.tsx"),
    source("mobile-offline-src/main.tsx"),
  ]);

  assert.match(newProject, /validPreselectedCategory && !preselectedSpeciesId\s*\?\s*validPreselectedCategory\s*:\s*"plant"/);
  assert.match(newProject, /inferProjectGuide\(systemCandidates, title, category\)/);
  assert.match(newProject, /const \[guideEdited, setGuideEdited\] = useState\(Boolean\(preselectedSystemName\)\)/);
  assert.match(newProject, /suggestionsOpen=\{suggestionsOpen\}/);
  assert.match(newProject, /mode: "local"/);
  assert.match(newProject, /category === "plant" && !normalizePlantingRegionForWrite\(plantingRegion\)/);
  assert.match(newProject, /请选择国家／地区、省／州和城市/);
  assert.match(newProject, /Choose a country, state\/province and city/);
  assert.match(newProject, /PlantingRegionField value=\{plantingRegion\} onChange=\{changePlantingRegion\} language=\{language\} required/);
  assert.match(mobileProject, /category === "plant" && !normalizedRegion/);
});

test("non-plant guides keep their browsing hierarchy with shared global search and plant-style related content", async () => {
  const [migration, indexPage, detailPage, guideLibrary, guideGenerator] = await Promise.all([
    source("supabase/migrations/20260829120000_expand_domain_guide_hierarchy.sql"),
    source("app/plant/page.tsx"),
    source("components/plant-detail/GuideDetailView.tsx"),
    source("lib/public-guide-library.ts"),
    source("scripts/guide-full/generator.ts"),
  ]);

  for (const section of [
    "水草",
    "鱼虾蟹",
    "螺贝",
    "蛙类",
    "龟蛇",
    "虫蝶",
    "蜘蛛",
    "鸟类",
    "庭院动物",
  ]) {
    assert.match(migration, new RegExp(`'${section}'`));
  }
  for (const entry of [
    "莫斯",
    "浮萍",
    "金鱼",
    "水晶虾",
    "河蚌",
    "蝾螈",
    "蜥蜴",
    "黑水虻",
    "螨",
    "白头鹎",
    "鹌鹑",
    "牛",
    "马",
  ]) {
    assert.match(migration, new RegExp(`'${entry}'`));
  }
  assert.match(migration, /\('system', '鱼缸鱼池'\)/);
  assert.doesNotMatch(migration, /\('system', '鱼池'\)/);
  assert.match(migration, /'filters'[\s\S]*?'light'[\s\S]*?'temperature'[\s\S]*?'growth_form'[\s\S]*?'difficulty'/);
  assert.match(migration, /where entry\.source = 'preset'/);
  assert.doesNotMatch(migration, /where entry\.category = 'plant'/);

  assert.match(indexPage, /searchInput=\{searchInput\}/);
  assert.match(indexPage, /globalResults=\{globalResults\}/);
  assert.match(indexPage, /publicGuideCategories/);
  assert.match(indexPage, /activeSection\?\.slug === "aquatic_plants"/);
  assert.match(indexPage, /matchesPublicGuideFilters/);
  assert.match(indexPage, /repeat\(auto-fit, minmax\(240px, 1fr\)\)/);
  assert.match(indexPage, /<FilterSelect[\s\S]*?label=\{t\.plant\.category\}/);
  assert.match(indexPage, /copy\.waterPlantFilters/);

  for (const template of [
    "aquarium_animal",
    "crustacean",
    "mollusk_aquatic",
    "mollusk_land",
    "amphibian",
    "reptile",
    "insect",
    "arachnid",
    "bird",
    "backyard_animal",
  ]) {
    assert.match(guideGenerator, new RegExp(`${template}:`));
  }
  assert.match(guideLibrary, /publicGuideWaterFilterOptions/);
  assert.match(guideLibrary, /getPublicGuideFilterTraits/);
  assert.match(guideLibrary, /matchesPublicGuideFilters/);

  assert.match(detailPage, /get_member_guide_content/);
  assert.doesNotMatch(detailPage, /can_create_content/);
  assert.match(detailPage, /GuideTab = "guide" \| "experience" \| "projects"/);
  assert.match(detailPage, /hydrateExperienceCardListItems/);
  assert.match(detailPage, /is_experience_card_public/);
  assert.match(detailPage, /<PlantRelatedArchives archives=\{relatedArchives\.slice\(0,\s*visibleRecords\)\}/);
  assert.match(detailPage, /\.eq\("category", entry\.category\)/);
  assert.match(detailPage, /\.eq\("system_name", entry\.name\)/);
});

test("plant cycles support days, years, and omitting misleading fixed cycles", async () => {
  const [migration, detailPage, zh, en] = await Promise.all([
    source("supabase/migrations/20260829054054_add_plant_cycle_display_rules.sql"),
    source("app/plant/[id]/page.tsx"),
    source("lib/i18n/zh.ts"),
    source("lib/i18n/en.ts"),
  ]);

  assert.match(migration, /cycle_unit in \('day', 'year', 'hidden'\)/);
  assert.match(migration, /add column if not exists cycle_min numeric/);
  assert.match(migration, /add column if not exists cycle_max numeric/);
  assert.match(migration, /set cycle_unit = 'hidden'/);
  assert.match(migration, /'perennial', 'tree', 'shrub'/);
  assert.match(detailPage, /hasMeaningfulGrowthCycle/);
  assert.match(detailPage, /cycle\.cycle_unit === "year"/);
  assert.match(detailPage, /showGrowthCycle \?/);
  assert.match(zh, /year_unit: " 年"/);
  assert.match(en, /year_unit: " years"/);
});

test("project title associates a unique guide in the selected category, without inventing IDs", async () => {
  const { build } = await import("esbuild");
  const { fileURLToPath } = await import("node:url");
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL("../lib/system-name-candidates.ts", import.meta.url))],
    bundle: true, write: false, platform: "node", format: "esm",
    alias: { "@": fileURLToPath(new URL("../", import.meta.url)) },
  });
  const { inferProjectGuide } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
  const tomato = { label: "番茄", category: "plant", source: "plant_species", plantId: "tomato", aliases: ["西红柿"] };
  const pepper = { label: "辣椒", category: "plant", source: "plant_species", plantId: "pepper" };
  const butterfly = { label: "蝴蝶", category: "insect_fish", source: "public_guide", id: "butterfly" };
  const rows = [tomato, pepper, butterfly];
  assert.equal(inferProjectGuide(rows, "阳台番茄", "plant"), tomato);
  assert.equal(inferProjectGuide(rows, "西红柿", "plant"), tomato);
  assert.equal(inferProjectGuide(rows, "观察蝴蝶", "insect_fish"), butterfly);
  assert.equal(inferProjectGuide(rows, "番茄与辣椒", "plant"), null);
  assert.equal(inferProjectGuide(rows, "蝴蝶", "plant"), null);
  assert.equal(inferProjectGuide(rows, "自定义项目", "plant"), null);
});

test("project forms put category first and keep guide suggestions collapsed until input", async () => {
  const native = await source("mobile-offline-src/main.tsx");
  const form = native.slice(native.indexOf("function ProjectForm("), native.indexOf("function FilePreview("));
  const web = await source("components/archive-ui/ArchiveNewProjectFormShell.tsx");
  const webPage = await source("app/archive/new/page.tsx");
  assert.doesNotMatch(webPage, /eyebrow=\{copy\.cloud_space\}/);
  assert.match(web, /textAlign: "center"/);
  assert.match(web, /background: "#f0f7ec"/);
  assert.match(web, /fontWeight: 650/);
  assert.ok(form.indexOf("{copy.category} *") < form.indexOf("{copy.title} *"));
  assert.ok(form.indexOf("{copy.title} *") < form.indexOf("{copy.systemName} *"));
  assert.match(form, /inferProjectGuide\(directory, title, category\)/);
  assert.match(form, /directory\.filter\(\(candidate\) => candidate\.category === category && candidate\.label\.toLowerCase\(\)\.includes\(guideKeyword\)\)/);
  assert.match(form, /guideInputActive && systemName\.trim\(\) && !selectedGuide/);
  assert.ok(web.indexOf("label={copy.category_required}") < web.indexOf("label={copy.project_name_required}"));
  assert.ok(web.indexOf("label={copy.project_name_required}") < web.indexOf("label={systemNameLabel}"));
  assert.match(webPage, /mode: "local"/);
  assert.match(webPage, /candidate\.label\.toLowerCase\(\)\.includes\(normalizedSuggestionQuery\)/);
  assert.match(webPage, /suggestionsOpen=\{suggestionsOpen\}/);
  assert.match(web, /position: "static"/);
  assert.match(web, /\$\{copy\.source\}（选填）/);
});

test("offline and online record creation permit a note without photos", async () => {
  const native = await source("mobile-offline-src/main.tsx");
  const form = native.slice(native.indexOf("function RecordForm("));
  const cloud = await source("app/archive/[id]/AddRecord.tsx");
  assert.match(form, /if \(!note\.trim\(\) && !files\.length && !keptImages\.length\)/);
  assert.match(form, /note,\s*record_time: isoTime,[\s\S]*?image_files: \[\]/);
  assert.match(form, /照片（选填，最多 10 张）/);
  assert.match(cloud, /if \(!text\.trim\(\) && files\.length === 0\)/);
  assert.match(cloud, /照片（选填，最多/);
});

test("personal space tabs keep project, experience, and media cards aligned", async () => {
  const [nav, workspace, archive, experience, videos, globalCss] = await Promise.all([
    source("components/archive-ui/PersonalSpaceSectionNav.tsx"),
    source("components/archive-ui/PersonalSpaceWebWorkspace.tsx"),
    source("app/archive/page.tsx"),
    source("components/experience-card/MyExperienceCardsContent.tsx"),
    source("components/video-card/MyVideoCardsContent.tsx"),
    source("app/globals.css"),
  ]);

  assert.ok(nav.includes('gridTemplateColumns: createProjectSlot ? "repeat(3, minmax(0, 1fr)) 120px 36px"'));
  const createSlot = nav.indexOf("{createProjectSlot ? <span");
  const searchSlot = nav.indexOf(": onSearch ? <button");
  assert.ok(createSlot >= 0 && searchSlot > createSlot);
  assert.match(archive, /personalSpaceDesktopCreateProjectStyle/);
  assert.match(workspace, /createProjectSlot=\{!mobile \? <Link href=\{createProjectHref\}/);
  assert.match(experience, /padding: "4px 0", marginBottom: 10/);
  assert.match(videos, /<section className="ls-owner-grid">/);
  assert.doesNotMatch(videos, /style=\{cardsStyle\}|const cardsStyle/);
  assert.match(globalCss, /scrollbar-gutter:stable/);
});

test("public discovery filters match My Projects category typography", async () => {
  const [discover, taxonomy, globalCss] = await Promise.all([
    source("components/discover/DiscoverFilterBar.tsx"),
    source("components/archive-ui/ArchiveTaxonomyPanel.tsx"),
    source("app/globals.css"),
  ]);

  assert.match(discover, /fontSize: 15/);
  assert.match(discover, /fontWeight: active \? 650 : 550/);
  assert.match(taxonomy, /fontSize: compact \? 13 : 15/);
  assert.match(taxonomy, /fontWeight: active \? 650 : 550/);
  assert.ok(globalCss.includes("font:inherit;font-size:15px;font-weight:550;"));
  assert.ok(globalCss.includes(".web-help-filter[aria-pressed=true] {background:#e6f3e1;color:#2e6335;font-weight:650}"));
  assert.ok(globalCss.includes(".web-help-filter {font-size:14px;font-weight:600}"));
  assert.ok(globalCss.includes(".web-help-filter[aria-pressed=true] {font-weight:700}"));

  const [experiencePage, filterCss] = await Promise.all([
    source("app/experience/page.tsx"),
    source("components/ui/CategoryFilterRow.module.css"),
  ]);
  assert.ok(experiencePage.includes("filterStyles.experience"));
  assert.ok(filterCss.includes(".row.experience .button {"));
  assert.ok(filterCss.includes('.row.experience .button[aria-pressed="true"] {'));
  assert.ok(filterCss.includes("font-size: var(--app-category-font-size, 15px);"));
  assert.ok(filterCss.includes("font-weight: var(--app-category-font-weight, 550);"));
  assert.ok(filterCss.includes("font-weight: var(--app-category-font-weight, 650);"));
  const followPage = await source("app/follow/page.tsx");
  assert.ok(followPage.includes("function primaryTabButtonStyle(active: boolean)"));
  assert.match(followPage, /fontSize: 16,\s+fontWeight: active \? 700 : 600,/);
  assert.match(followPage, /fontSize: web \? 15 : 13,\s+fontWeight: web \? \(active \? 650 : 550\) : 650,/);
  assert.match(followPage, /function followedUserAllButtonStyle\(active: boolean, web = false\)/);
  assert.match(followPage, /fontWeight: web \? \(active \? 650 : 550\) : \(active \? 750 : 650\),/);
  assert.equal((followPage.match(/style=\{primaryTabButtonStyle\(activeTab ===/g) || []).length, 3);
  const [followedCategoryControls, flatCategoryRail, taxonomyPanel] = await Promise.all([
    source("components/follow/FollowedCategoryControls.tsx"),
    source("components/archive-ui/FlatCategoryRail.tsx"),
    source("components/archive-ui/ArchiveTaxonomyPanel.tsx"),
  ]);
  assert.ok(followedCategoryControls.includes("webTypography={web}"));
  assert.ok(flatCategoryRail.includes("webTypography={webTypography}"));
  assert.ok(taxonomyPanel.includes("webTypography={webTypography}"));
  assert.match(taxonomyPanel, /--app-category-font-weight, \$\{active \? 650 : webTypography && !compact \? 550 : 500\}/);
  const guideTabsCss = await source("components/plant/GuideCategoryTabs.module.css");
  assert.match(guideTabsCss, /\.tabs button\s*\{[\s\S]*font-size: 15px;[\s\S]*font-weight: 550;/);
  assert.match(guideTabsCss, /\.tabs button\[aria-current="page"\]\s*\{[\s\S]*font-weight: 650;/);
  assert.ok(filterCss.includes("font-size: var(--app-category-font-size, 13px);"));
});

test("new projects suggest without filling, reset after clearing, and offer an explicit custom name", async () => {
  const web = await source("app/archive/new/page.tsx");
  const app = await source("mobile-offline-src/main.tsx");
  const selector = await source("components/archive/SystemNameSelector.tsx");
  assert.doesNotMatch(web, /setSystemName\(inferred|const name = inferred|onResolveCandidate=/);
  assert.match(web, /if \(!value\.trim\(\)\) resetGuide\(\)/);
  assert.match(web, /function resetGuide\(\)[^}]*setGuideEdited\(false\)[^}]*setSystemName\(""\)[^}]*setSpeciesId\(null\)/);
  assert.match(web, /fallbackName=\{!guideEdited && !systemOptions.length \? title.trim\(\) : ""\}/);
  assert.match(web, /const cleanSystemName = systemName.trim\(\)/);
  assert.match(web, /<SystemNameSelector\s+inlineSuggestions/);
  assert.match(selector, /data-ls-dropdown=\{inlineSuggestions \? undefined : "suggestions"\}/);
  assert.doesNotMatch(app, /setSelectedGuide\(inferred|setSystemName\(inferred/);
  assert.match(app, /if \(!archive && !event.target.value.trim\(\)\)[^}]*setGuideEdited\(false\)[^}]*setSelectedGuide\(undefined\)[^}]*setSystemName\(""\)/);
  assert.doesNotMatch(app, /customConfirmed|setCustomConfirmed/);
  for (const form of [web, app]) {
    assert.doesNotMatch(form, /未找到匹配指引|作为备选名|作为指引候选名/);
    assert.match(form, /无匹配，「.+」加入系统候选指引名。/);
    assert.match(form, /aliases\?\.some\(\(alias\) => alias.toLowerCase\(\).includes/);
  }
});
