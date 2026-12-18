import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync(new URL("../app/market/page.tsx", import.meta.url), "utf8");
const messages = readFileSync(new URL("../components/market/MarketMessageLink.tsx", import.meta.url), "utf8");

test("desktop market reserves header space before authentication and feed data arrive", () => {
  assert.ok(page.includes("const stableDesktopHeader = !shellNavigate && !isMobileViewport;"));
  assert.ok(page.includes("stableDesktopHeader ? { ...headerStyle, minHeight: 44 }"));
  assert.ok(page.includes("currentUserId || stableDesktopHeader"));
  assert.ok(page.includes('aria-hidden="true" style={{ ...mineButtonStyle, visibility: "hidden" }}'));
  assert.ok(page.includes("reserveLayout={stableDesktopHeader} enabled={Boolean(currentUserId)}"));
});

test("message placeholder is inert and unread changes retain reserved space", () => {
  assert.ok(messages.includes("if (!enabled) return;"));
  assert.ok(messages.includes("if (!enabled || !userId)"));
  assert.ok(messages.includes('reserveLayout ? <span aria-hidden="true" style={{ ...style, visibility: "hidden" }}>'));
  assert.ok(messages.includes('unreadCount > 0 || reserveLayout'));
  assert.ok(messages.includes('minWidth: 28, visibility: enabled && userId && unreadCount > 0 ? "visible" : "hidden"'));
  assert.ok(messages.includes("reserveLayout = false, enabled = true"));
});
