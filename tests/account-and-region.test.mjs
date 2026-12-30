import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

async function moduleFrom(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, write: false, platform: "node", format: "esm" });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString("base64")}`);
}
const numbers = await moduleFrom("lib/account-number.ts");
const memberships = await moduleFrom("lib/membership.ts");
const auth = await moduleFrom("lib/auth-return.ts");
const regions = await moduleFrom("lib/planting-region.ts");
const photos = await moduleFrom("lib/image-compression.ts");

test("all compact account numbers round-trip without duplicates or I/O segments", () => {
  const seen = new Set();
  for (let sequence = 1; sequence <= numbers.MAX_COMPACT_ACCOUNT_SEQUENCE; sequence++) {
    const suffix = numbers.formatAccountSequence(sequence);
    assert.equal(suffix.length, 3);
    assert.doesNotMatch(suffix, /[IO]/);
    assert.ok(!seen.has(suffix));
    seen.add(suffix);
    assert.equal(numbers.parseAccountNumber(`LSa2026${suffix}`).registrationSequence, sequence);
  }
  assert.equal(numbers.formatAccountSequence(3376), null);
  assert.equal(numbers.formatAccountSequence(0), null);
  assert.equal(numbers.parseAccountNumber("LSa2026A00"), null);
  assert.equal(numbers.parseAccountNumber("LSa2026000"), null);
  assert.equal(numbers.parseAccountNumber("LSa2026I01"), null);
});

test("old account numbers remain equivalent only for their exact year, class and permanent rank", () => {
  assert.equal(numbers.formatAccountNumber("LSa-2026-0001"), "LSa2026001");
  assert.equal(numbers.matchesAccountConfirmation("LSa2026A01", "LSa-2026-1000"), true);
  for (const wrong of ["LSa2026A02", "LSb2026A01", "LSa2027A01", "", "a-user-id"]) {
    assert.equal(numbers.matchesAccountConfirmation(wrong, "LSa-2026-1000"), false);
  }
  assert.equal(numbers.formatAccountNumber("LSa-2026-9999"), "LSa-2026-9999");
  assert.equal(numbers.matchesAccountConfirmation("same-uuid", "same-uuid"), true);
});

test("visitor, Free, expired memberships and unresolved states are distinct", () => {
  const label = (args) => memberships.getUserTypeLabel(args);
  assert.equal(label({signedIn:false}), "游客");
  assert.equal(label({signedIn:true, membership:null}), "暂时无法读取");
  assert.equal(label({signedIn:true, membership:null, failed:true}), "暂时无法读取");
  assert.equal(label({signedIn:true, loading:true}), "读取中…");
  assert.equal(label({signedIn:true, membership:{plan:"trial",can_create_content:true}}), "Free");
  assert.equal(label({signedIn:true, membership:{plan:"trial",can_create_content:false}}), "Free");
  assert.equal(label({signedIn:true, membership:{plan:"basic",status:"expired"}}), "Free");
  assert.equal(label({signedIn:true, membership:{plan:"admin"}}), "Free");
});

test("email redirects always use the official domain with safe internal return paths", () => {
  assert.equal(auth.buildAuthEmailRedirect("recovery"), "https://life-space.uk/auth/confirm?type=recovery");
  for (const unsafe of ["https://example.test", "//example.test", "/\\example.test", "/auth/confirm", "/login", "/archive\n"]) {
    const url = new URL(auth.buildAuthEmailRedirect("signup", unsafe));
    assert.equal(url.origin, "https://life-space.uk");
    assert.equal(url.pathname, "/auth/confirm");
    assert.equal(url.searchParams.get("returnTo"), "/archive");
  }
  assert.equal(new URL(auth.buildAuthEmailRedirect("signup", "/membership#cloud-trial")).searchParams.get("returnTo"), "/membership#cloud-trial");
});

test("027 auth email redirect rejects QA-to-production and mismatched callback environments", () => {
  const oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const oldOrigin = process.env.NEXT_PUBLIC_AUTH_REDIRECT_ORIGIN;
  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://mablwxlipcgbmbnfdbkc.supabase.co";
    delete process.env.NEXT_PUBLIC_AUTH_REDIRECT_ORIGIN;
    assert.throws(() => auth.buildAuthEmailRedirect("signup"), /qa_auth_redirect_origin_missing/);
    process.env.NEXT_PUBLIC_AUTH_REDIRECT_ORIGIN = "https://life-space.uk";
    assert.throws(() => auth.buildAuthEmailRedirect("recovery"), /qa_auth_redirect_to_production_rejected/);
    process.env.NEXT_PUBLIC_AUTH_REDIRECT_ORIGIN = "https://qa.example.org";
    assert.equal(new URL(auth.buildAuthEmailRedirect("signup", "/archive")).origin, "https://qa.example.org");
    process.env.NEXT_PUBLIC_AUTH_REDIRECT_ORIGIN = "http://qa.example.org";
    assert.throws(() => auth.buildAuthEmailRedirect("signup"), /invalid_auth_redirect_origin/);
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://eidltoikfpnrzxruvawf.supabase.co";
    process.env.NEXT_PUBLIC_AUTH_REDIRECT_ORIGIN = "https://qa.example.org";
    assert.throws(() => auth.buildAuthEmailRedirect("recovery"), /production_auth_redirect_mismatch/);
  } finally {
    if (oldUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = oldUrl;
    if (oldOrigin === undefined) delete process.env.NEXT_PUBLIC_AUTH_REDIRECT_ORIGIN;
    else process.env.NEXT_PUBLIC_AUTH_REDIRECT_ORIGIN = oldOrigin;
  }
});

test("coarse project region never inherits a profile street address or record GPS", () => {
  const input = { country_code:"CN", country_name:"中国", region_name:"浙江", city_name:"宁波", location:"某路99号", latitude:29.8, longitude:121.5 };
  assert.deepEqual(regions.normalizePlantingRegion(input), {country_code:"CN",country_name:"中国",region_name:"浙江",city_name:"宁波"});
  assert.equal(regions.normalizePlantingRegion({location:"某路99号"}), null);
  const provinceOnly = regions.normalizePlantingRegion({...input, city_name:""});
  assert.deepEqual(provinceOnly, {country_code:"CN",country_name:"中国",region_name:"浙江",city_name:""});
  assert.equal("location" in provinceOnly, false);
  assert.equal("latitude" in provinceOnly, false);
  assert.equal("longitude" in provinceOnly, false);
  assert.equal(regions.normalizePlantingRegion({...input, city_name:22}), null);
  assert.equal(regions.formatPlantingRegion(input), "中国 · 浙江 · 宁波");
  assert.equal(regions.normalizePlantingRegionForWrite({...input, city_name:""}), null);
  assert.equal(regions.normalizePlantingRegionForWrite({...input, region_name:""}), null);
  assert.equal(regions.normalizePlantingRegionForWrite(input).district_name, "");
  const four = {...input, district_name:" 鄞州区 "};
  assert.deepEqual(regions.normalizePlantingRegionForWrite(four), {country_code:"CN",country_name:"中国",region_name:"浙江",city_name:"宁波",district_name:"鄞州区"});
  assert.equal(regions.formatPlantingRegion(four), "中国 · 浙江 · 宁波 · 鄞州区");
  assert.equal(regions.normalizePlantingRegionForWrite({...four, city_name:""}), null);
  assert.equal(regions.normalizePlantingRegion({...input, district_name:22}), null);
  assert.equal(regions.normalizePlantingRegion({...input, district_name:"a\u0001b"}), null);
  assert.equal(regions.normalizePlantingRegion({...input, district_name:"x".repeat(81)}), null);
});

test("cloud processing failures cannot silently upload the original photo", async () => {
  const original = new File([new Uint8Array([255,216,255,225,0,1])], "camera.jpg", {type:"image/jpeg"});
  delete globalThis.window;
  await assert.rejects(photos.standardizeRecordPhotoFile(original, {requireSanitized:true}), /Could not process/);
  assert.equal((await photos.standardizeRecordPhotoFile(original)).file, original);
});
