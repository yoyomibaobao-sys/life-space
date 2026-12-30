import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const card = read("../components/market/MobileMarketFeedCard.tsx");
const detail = read("../components/market/MarketDetailView.tsx");
const css = read("../components/market/MarketDetailView.module.css");
const globals = read("../app/globals.css");

test("market desktop title matches My Space owner-project typography without changing app title", () => {
  assert.match(globals, /\.owner-project-names > button \{[\s\S]*?font-weight:650;/);
  assert.match(globals, /\.owner-project-names > button:first-child \{ font-size: 15px;/);
  assert.match(card, /const desktopWeb = web && !compact && !app;/);
  assert.match(card, /desktopWeb \? webTitleStyle : titleStyle/);
  assert.match(card, /const webTitleStyle: CSSProperties = \{ \.\.\.titleStyle, fontSize: 15, fontWeight: 650 \}/);
  assert.match(card, /const titleStyle: CSSProperties = \{[^\n]*fontWeight: 700/);
});

test("website market detail keeps desktop split layout at 760px and expands first photo if no cover", () => {
  assert.match(detail, /!android && \(coverImageUrl \|\| additionalMarketMedia.length\) \? `market-listing-wide \$\{styles.webWidePanel\}`/);
  assert.match(css, /@media \(min-width: 760px\)/);
  assert.match(css, /\.webWidePanel \{[\s\S]*?display: grid;[\s\S]*?grid-template-columns: minmax\(0, \.8fr\) minmax\(0, 1fr\)/);
  assert.match(css, /:not\(:has\(> button\)\) > section > div:last-child > button:first-child \{\s*grid-column: 1 \/ -1;/);
  assert.match(css, /button:first-child > img \{[\s\S]*?object-fit: contain !important;/);
});

test("Android market copy distributes short rows down to the thumbnail baseline", () => {
  const shell = read("../mobile-offline-src/offline.css");
  assert.match(card, /contentStyle, justifyContent: "space-between"/);
  assert.match(card, /const contentStyle: CSSProperties = \{[^}]*minHeight: side[^}]*flexDirection: "column"/);
  assert.doesNotMatch(shell, /\[data-app-market-copy\]\s*\{[^}]*justify-content:\s*flex-start/);
  assert.match(card, /contentStyle, justifyContent: "space-between", gap: 1/);
  assert.match(card, /app \? \{ \.\.\.headerStyle, flexWrap: "nowrap" \}/);
  assert.match(shell, /\[data-market-posts\] \[data-app-market-copy\]\s*\{[^}]*gap: 1px !important/);
  assert.match(shell, /\[data-app-market-copy\] > h2\s*\{[^}]*line-height: 1\.2 !important/);
});

test("Android market summaries retain two complete lines under APP typography", () => {
  const shell = read("../mobile-offline-src/offline.css");
  assert.match(card, /descriptionStyle[^\n]*WebkitLineClamp: 2/);
  assert.match(shell, /\[data-app-market-copy\] > p\s*\{[^}]*max-height: none !important;[^}]*flex: 0 0 auto !important;/);
});

test("Android market cards share one price and delivery-method line, including no-price listings", () => {
  assert.match(card, /app && \(price \|\| method\) \? \([\s\S]*?<div style=\{appPriceMethodStyle\}>[\s\S]*?\{price \?[\s\S]*?\{method \?/);
  assert.match(card, /!app && method \? <div style=\{methodStyle\}>/);
  assert.match(card, /!app && !compact && price/);
  assert.match(card, /appPriceMethodStyle: CSSProperties = \{[^}]*display: "flex"[^}]*alignItems: "baseline"/);
});
