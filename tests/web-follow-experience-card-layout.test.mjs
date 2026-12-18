import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function source(path) {
  return readFile(new URL("../" + path, import.meta.url), "utf8");
}

test("followed experience card menu is placed in the title row below the image", async () => {
  const [gallery, summary, summaryCss] = await Promise.all([
    source("components/experience-card/PublicExperienceGallery.tsx"),
    source("components/experience-card/ExperienceCardSummary.tsx"),
    source("components/experience-card/ExperienceCardSummary.module.css"),
  ]);

  assert.ok(!gallery.includes('position:"absolute",right:6,top:6'));
  assert.ok(gallery.includes("<ExperienceCardSummary item={item} gallery titleAction={categoryAction?.(item)} />"));
  assert.ok(summary.includes("titleAction?: ReactNode"));
  assert.ok(summary.includes("className={styles.galleryTitleRow}"));
  assert.ok(summary.includes('className={styles.galleryTitleAction} data-no-card-nav="true"'));
  assert.ok(summaryCss.includes(".galleryTitleRow {"));
  assert.ok(summaryCss.includes(".galleryTitleAction :global(button) {"));
});

test("the experience card footer content and gallery layout remain intact", async () => {
  const [summary, summaryCss] = await Promise.all([
    source("components/experience-card/ExperienceCardSummary.tsx"),
    source("components/experience-card/ExperienceCardSummary.module.css"),
  ]);

  assert.ok(summary.includes("styles.galleryFooter"));
  assert.ok(summary.includes("styles.galleryMetrics"));
  assert.ok(summary.includes("styles.galleryDetails"));
  assert.ok(summaryCss.includes(".galleryFooter {"));
  assert.ok(summaryCss.includes("justify-content: space-between;"));
});

test("My Space experience category filters use the same typography as project category filters", async () => {
  const [experience, taxonomy] = await Promise.all([
    source("components/experience-card/MyExperienceCardsContent.tsx"),
    source("components/archive-ui/ArchiveTaxonomyPanel.tsx"),
  ]);
  assert.ok(experience.includes("categoryFilterButtonStyle(category === \"all\")"));
  assert.ok(experience.includes("categoryFilterButtonStyle(category === value)"));
  assert.ok(experience.includes("fontSize: 15"));
  assert.ok(experience.includes("fontWeight: active ? 650 : 550"));
  assert.ok(taxonomy.includes("fontSize: compact ? 13 : 15"));
  assert.ok(taxonomy.includes("fontWeight: active ? 650 : 550"));
});
