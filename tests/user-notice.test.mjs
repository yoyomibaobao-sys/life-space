import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { transformSync } from "esbuild";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const source = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const require = createRequire(import.meta.url);
function compile(path, mocks = {}) {
  const exports = {};
  const { code } = transformSync(source(path), { loader: "tsx", format: "cjs", jsx: "automatic" });
  const module = { exports };
  new Function("require", "module", "exports", code)(name => mocks[name] ?? require(name), module, exports);
  return module.exports;
}

const { authNotice, photoNotice } = compile("lib/user-notice.ts");
test("Provider errors stay out of both languages", () => {
  for (const lang of ["zh", "en"]) for (const action of ["login", "send", "register"]) {
    for (const detail of ["captcha protection: invalid-input-secret", "Failed to fetch", "SQLSTATE 23505", "rate limit exceeded", "unexpected"]) {
      const result = authNotice(detail, lang, action);
      assert.ok(result.length > 8 && !result.includes(detail));
      assert.equal(/[\u4e00-\u9fff]/.test(result), lang === "zh");
    }
  }
});
test("Incomplete and uncertain uploads never report full success", () => {
  assert.equal(photoNotice(3, 3, "zh", "完成"), "完成");
  assert.match(photoNotice(2, 5, "zh", "完成"), /2 张.*3 张未确认/);
  assert.match(photoNotice(0, 1, "en", "Done"), /1 unconfirmed/);
  assert.match(source("app/archive/[id]/page.tsx"), /!pendingConfirmation && options.emptyMessage/);
});
test("PayPal return route alone does not establish payment", () => {
  const copy = source("lib/i18n/paypal-payment.ts");
  assert.match(copy, /请勿重复付款/);
  assert.doesNotMatch(copy, /success_title: "(PayPal 付款成功|PayPal payment complete)"/);
});

for (const shell of [true, false]) for (const language of ["zh","en"]) {
  const zh = language === "zh";
  const t = { market: {loading: zh ? "正在读取" : "Loading"}, archive_workspace: {offline_notice: zh ? "当前未联网" : "Offline"}, discover: {reload: zh ? "重新加载" : "Reload"} };
  for (const [status, transportStatus] of [["checking","connected"],["offline","connected"],["offline","disconnected"]]) {
    test([shell ? "app" : "web", language, status, transportStatus].join(" "), () => {
      const view = compile("components/mobile/MobileNetworkUnavailableState.tsx", {
        "@/lib/i18n/useLanguage": {useLanguage: () => ({language, t})},
        "@/lib/android-connectivity": {useAndroidConnectivityStatus: () => ({status, transportStatus})},
        "@/components/navigation/InternalLink": {useInternalNavigate: () => shell},
        "@/components/discover/DiscoverProjectFeed.module.css": {},
      }).default;
      const html = renderToStaticMarkup(createElement(view));
      if (status === "checking") {
        if (shell) {
          assert.match(html, /aria-busy="true"/);
          assert.ok(!html.includes(t.market.loading));
          assert.doesNotMatch(html, /<progress/);
        } else assert.ok(html.includes(t.market.loading));
        assert.doesNotMatch(html, /未联网|Offline|button/);
      } else if (shell) {
        assert.ok(html.includes(zh ? "当前离线，联网后自动加载" : "Offline. Content will load when connected."));
        assert.doesNotMatch(html, /<button/);
      } else {
        assert.ok(html.includes(t.discover.reload));
        assert.match(html, transportStatus === "connected" ? /连接服务|Service unavailable/ : /未联网|Offline/);
      }
    });
  }
}

test("Market image failures retain pending status and hide provider errors", () => {
  const {marketImageNotice} = compile("lib/user-notice.ts");
  const copy = {image_state_pending:"待确认",image_save_failed:"保存失败",image_upload_failed:"上传失败"};
  assert.equal(marketImageNotice(new Error("SQLSTATE 23505"), "zh", copy), "上传失败");
  assert.equal(marketImageNotice(new Error("待确认"), "zh", copy), "待确认");
  assert.match(marketImageNotice(new Error("云空间容量不足，请先清理图片或调整空间容量。"), "en", copy), /cloud space/);
});

for (const language of ["zh", "en"]) {
  test("Recovery pages offer home and feedback without exposing errors " + language, () => {
    const view = compile("components/RecoveryPage.tsx", {
      "@/lib/i18n/useLanguage": {useLanguage: () => ({language})}
    }).default;
    for (const missing of [true, false]) {
      const html = renderToStaticMarkup(createElement(view, {missing, error: new Error("SQLSTATE 23505")}));
      assert.doesNotMatch(html, /SQLSTATE/);
      assert.match(html, /href="\/"/);
      assert.match(html, /href="\/feedback"/);
      assert.equal(html.includes("<button"), !missing);
      assert.ok(html.includes(language === "zh" ? "返回首页" : "Home"));
    }
  });
}

test("APP detail refresh never displays raw exceptions", () => {
  assert.doesNotMatch(source("components/archive-ui/CloudArchiveDetailController.tsx"), /setError\(String\(cause\)\)/);
});

test("APP welcome differentiates slow, disconnected and unavailable services", () => {
  const {connectionNotice} = compile("lib/user-notice.ts");
  const state = {status:"checking",transportStatus:"connected"};
  assert.match(connectionNotice(state,"zh"), /正在检查/);
  assert.match(connectionNotice({...state,status:"offline"},"zh"), /连接服务/);
  assert.match(connectionNotice({status:"offline",transportStatus:"disconnected"},"zh"), /手机未联网/);
  assert.match(connectionNotice(state,"en"), /Checking/);
  assert.match(source("mobile-offline-src/main.tsx"), /showToast\(connectionNotice\(state, language\)\)/);
});
