import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
const root=path.resolve(import.meta.dirname,"..");
async function load(file) {
  const bundle=await build({entryPoints:[path.join(root,file)],absWorkingDir:root,bundle:true,platform:"node",format:"esm",write:false,alias:{"@":root}});
  return import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
}
const types=await load("lib/market-types.ts");
const region=await load("lib/market-region.ts");
const routes=await load("lib/android-shell-app-routes.ts");
const marketMigration=fs.readFileSync(path.join(root,"supabase/migrations/20261201033058_market_listing_fields_20261201.sql"),"utf8");
test("delivery methods close on external pointer or Escape without clearing selections",()=>{
  const fields=fs.readFileSync(path.join(root,"components/market/MarketListingFields.tsx"),"utf8");
  assert.match(fields,/!menuRef\.current\?\.contains\(event.target\)\) setOpen\(false\)/);
  assert.match(fields,/document\.addEventListener\("pointerdown", closeOutside, true\)/);
  assert.match(fields,/event\.key === "Escape"/);
  assert.match(fields,/<details ref=\{menuRef\} open=\{open\}/);
  assert.match(fs.readFileSync(path.join(root,"lib/i18n/zh.ts"),"utf8"),/transaction_method: "交货方式"/);
  assert.match(fs.readFileSync(path.join(root,"lib/i18n/en.ts"),"utf8"),/transaction_method: "Delivery method"/);
  assert.match(fields,/选择交货方式/);
  assert.match(fields,/Select delivery method/);
});
test("market publication timestamp has a schema column, legacy backfill and server-owned lifecycle trigger",()=>{
  assert.match(marketMigration,/add column if not exists published_at timestamptz/);
  assert.match(marketMigration,/update public\.market_posts\s+set published_at = created_at\s+where published_at is null/i);
  assert.match(marketMigration,/alter column published_at set default now\(\)/i);
  assert.match(marketMigration,/create(?: or replace)? function public\.set_market_posts_published_at\(\)/i);
  assert.match(marketMigration,/new\.published_at := clock_timestamp\(\)/i);
  assert.match(marketMigration,/new\.status = 'active' and old\.status = 'ended'/i);
  assert.match(marketMigration,/new\.published_at := old\.published_at/i);
  assert.match(marketMigration,/before insert or update of status, published_at/i);
});
test("four stable types and conditional free-text price",()=>{
  assert.deepEqual(types.getMarketPostTypeOptions("zh").map(x=>x.label),["出售","赠送","求购","交换"]);
  assert.deepEqual(types.getMarketPostTypeOptions("en").map(x=>x.value),["offer","gift","wanted","exchange"]);
  for (const price of ["面议","10元/棵","100元每颗"]) {
    for(const type of ["offer","wanted"]) assert.equal(types.marketListingFields(type,price,[],"").price_text,price);
    for(const type of ["exchange","gift"]) {
      assert.equal(types.marketListingFields(type,price,[],"").price_text,null);
      assert.equal(types.getMarketPrice({post_type:type,price_text:price}),"");
    }
  }
  assert.equal(types.marketListingFields("offer","   ",[],"").price_text,null);
  assert.equal(types.isValidMarketPostType(""),false);
  assert.equal(types.isValidMarketItemCategory(""),false);
});
test("optional transaction fields preserve valid selections, omit blanks and don't set region",()=>{
  assert.deepEqual(types.marketListingFields("offer","面议",["courier","pickup","courier","invalid"],"宁波鄞州"),{
    price_text:"面议",transaction_methods:["pickup","courier"],transaction_place:"宁波鄞州"
  });
  assert.equal(types.formatMarketTransactionMethods(["pickup","courier","delivery_to_place"],"zh"),"自提、快递、送到指定地点");
  assert.deepEqual(types.marketListingFields("gift","",[],"  "),{price_text:null,transaction_methods:[],transaction_place:null});
});
test("single card timestamp, actual newer update only, legacy created_at fallback",()=>{
  const p="2026-12-01T00:00:00Z",u="2026-12-01T00:01:00Z";
  assert.equal(types.getMarketCardTime({created_at:p,published_at:p,updated_at:u}),u);
  assert.equal(types.getMarketUpdatedTime({created_at:p,published_at:p,updated_at:p}),null);
  assert.equal(types.getMarketUpdatedTime({created_at:p,published_at:u,updated_at:p}),null);
  assert.equal(types.getMarketCardTime({created_at:p,published_at:null,updated_at:null}),p);
});
test("region is independent of title, text, username and transaction place",()=>{
  const item={country_name:"中国",region_name:"浙江",city_name:"宁波市",title:"地中海玫瑰",description:"重庆",transaction_place:"杭州"};
  const profile={country_name:"日本",city_name:"东京",username:"上海"};
  for(const input of ["地中海","重庆","杭州","东京","上海"]) assert.equal(region.scoreMarketRegion(item,profile,input),0,input);
  assert.equal(region.getMarketCity(item,profile),"宁波市");
  assert.equal(region.scoreMarketRegion(item,profile,"宁波市"),4);
  assert.equal(region.scoreMarketRegion(item,profile,"寧波"),4);
  assert.ok(region.scoreMarketRegion(item,profile,"ningbo")>0);
  assert.ok(region.scoreMarketRegion(item,profile,"浙")>0);
  assert.ok(region.scoreMarketRegion(item,profile,"China")>0);
});
test("correct local readings, aliases and full/partial match priority",()=>{
  for(const [city,correct,wrong] of [["乐清市","yueqing","leqing"],["六安市","luan","liuan"],["重庆市","chongqing","zhongqing"],["蚌埠市","bengbu","bangbu"]]){
    assert.ok(region.scoreMarketRegion({city_name:city},null,correct)>0,city);
    assert.equal(region.scoreMarketRegion({city_name:city},null,wrong),0,city);
  }
  assert.ok(region.scoreMarketRegion({city_name:"纽约"},null,"NYC")>0);
  assert.ok(region.scoreMarketRegion({country_name:"Brazil"},null,"巴西")>0);
  assert.equal(region.scoreMarketRegion({city_name:"新加坡市"},null,"新加"),3);
});
test("legacy publication city and profile city fallback; no invented address city",()=>{
  assert.equal(region.getMarketCity({location_text:"中国 · 浙江 · 宁波"}, {city_name:"杭州"}),"宁波");
  assert.equal(region.getMarketCity({location_text:"宁波市海曙区某路12号"},{city_name:"杭州"}),"杭州");
  assert.equal(region.getMarketCity({transaction_place:"宁波"},null),"");
  assert.equal(region.scoreMarketRegion({transaction_place:"宁波"},null,"宁波"),0);
});
test("Android edit route remains internal and distinct from listing detail",()=>{
  assert.deepEqual(routes.parseAndroidShellPath("/market/abc/edit"),{kind:"market-edit",id:"abc"});
  assert.equal(routes.getAndroidRouteCapability("/market/abc/edit"),"online-controller");
  assert.deepEqual(routes.parseAndroidShellPath("/market/abc"),{kind:"market-detail",id:"abc"});
});
test("both surfaces share cards, fields and edit/detail actions",()=>{
  const read=f=>fs.readFileSync(path.join(root,f),"utf8");
  for(const file of ["app/market/new/page.tsx","app/market/[id]/edit/page.tsx"]){
    const text=read(file);
    const markers=["t.market.title_label","t.market.category","<MarketTypePriceFields","t.market.optional_external_link","<MarketTransactionFields","t.market.description","t.market.optional_archive"];
    let at=text.indexOf("<div style={formStyle}>");
    for(const marker of markers){const next=text.indexOf(marker,at+1);assert.ok(next>at,marker);at=next;}
    assert.match(text,/marketListingFields\(postType, price, transactionMethods, transactionPlace\)/);
  }
  for(const file of ["app/market/page.tsx","app/market/mine/page.tsx"]) assert.match(read(file),/<MobileMarketFeedCard/);
  const card=read("components/market/MobileMarketFeedCard.tsx");
  assert.match(card,/getMarketCardTime\(item\)/); assert.doesNotMatch(card,/archive\?\.title|source_record_id/);
  assert.match(card,/WebkitLineClamp: 2/); assert.match(card,/height: side/);
  assert.match(read("components/market/MarketOwnerActions.tsx"),/currentUserId === item\.user_id/);
  assert.doesNotMatch(read("app/market/page.tsx"),/<datalist|list="market-location-options"/);
});
