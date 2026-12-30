import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const read = name => readFileSync(new URL(`../scripts/guide-full/${name}`, import.meta.url), "utf8");
const sql = read("ecology-library-review-20261229.sql");
const original = JSON.parse(read("ecology-parameters-20261228.sql").split("$rows$")[1]);
const plants = JSON.parse(sql.split("$plant_rows$")[1]);
const added = JSON.parse(sql.split("$new_rows$")[1]);

test("review covers every original water plant, expands specific ecology guides, and never fabricates a mixed-species range", () => {
  assert.deepEqual(plants.map(x => x.n).sort(), original.filter(x => x.slug === "aquatic_plants").map(x => x.n).sort());
  assert.equal(new Set(added.map(x => x.n)).size, added.length);
  assert.equal(plants.find(x => x.n === "莫斯").regime, "cool_ambient");
  assert.equal(plants.find(x => x.n === "狐尾藻").regime, null);
  for (const row of added) {
    assert.ok(row.url.startsWith("https://"));
    assert.ok(row.zh && row.summary_en && row.z.length && row.e.length && row.p.length);
    assert.ok(row.p.every(p => p.length === 4 && p.every(Boolean)));
    assert.ok(!row.f.temperature_regimes || row.f.temperature_regimes.length === 1);
    if (row.f.temperature_min_c != null) assert.ok(row.p.some(p => p[2] === `${row.f.temperature_min_c}–${row.f.temperature_max_c}℃`));
  }
  const get = n => added.find(x => x.n === n);
  assert.deepEqual(get("鳗草").f.water_types,["marine"]);
  assert.deepEqual(get("海葡萄").f.temperature_regimes,["tropical"]);
  assert.deepEqual(get("白云金丝鱼").f.temperature_regimes,["cool_ambient"]);
  assert.deepEqual(get("小丑鱼").f.water_types,["marine"]);
  for (const name of ["水龟","半水龟","陆龟","巴西龟","玉米蛇","豹纹守宫"]) assert.equal(get(name).slug,"reptiles");
  assert.doesNotMatch(sql, /delete from|alter table|update public\.guide_entries/i);
});

test("isolated PostgreSQL: preserve existing IDs/content and non-ecology rows, add bilingual private content, rerun safely", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema private;
      create function public.normalize_guide_name(text) returns text language sql immutable as $$select lower(trim($1))$$;
      create table public.guide_sections(id uuid primary key default gen_random_uuid(),category text,slug text,unique(category,slug));
      create table public.guide_entries(id uuid primary key default gen_random_uuid(),category text,name text,normalized_name text,source text,section_id uuid references public.guide_sections(id),name_en text,summary text,summary_en text,content_template text,content jsonb,content_en jsonb,sort_order int,is_active bool,unique(category,normalized_name));
      create table private.guide_member_content(guide_id uuid primary key references public.guide_entries(id),content_zh jsonb,content_en jsonb);
      create table private.guide_member_filters(guide_id uuid primary key references public.guide_entries(id),filters jsonb);`);
    for (const slug of [...new Set(original.map(x=>x.slug))]) await db.query("insert into public.guide_sections(category,slug) values('insect_fish',$1)",[slug]);
    const baseline={parameters:[{label:"原有参数",value:"保留"}],sources:[],sections:[{title:"原有内容",items:["不改变"]}],cautions:[]};
    for (const row of original) {
      const {rows:[{id}]}=await db.query("insert into public.guide_entries(category,name,normalized_name,source,section_id,content,content_en,is_active) select 'insect_fish',$1,$1,'preset',id,'{}','{}',true from public.guide_sections where slug=$2 returning id",[row.n,row.slug]);
      await db.query("insert into private.guide_member_content values($1,$2,$3)",[id,JSON.stringify({...baseline,parameters:[...baseline.parameters,...row.zh]}),JSON.stringify({...baseline,parameters:[...baseline.parameters,...row.en]})]);
      await db.query("insert into private.guide_member_filters values($1,$2)",[id,JSON.stringify({...row.filter,other_key:"keep",...(row.n==="米虾"||row.n==="金鱼藻"?{temperature_regimes:["cool_ambient","tropical"]}:{})})]);
    }
    const {rows:[{id:otherId}]}=await db.query("insert into public.guide_entries(category,name,normalized_name,source,content,content_en,is_active) values('plant','测试植物','测试植物','preset','{}','{}',true) returning id");
    await db.query("insert into private.guide_member_filters values($1,$2)",[otherId,JSON.stringify({temperature_regimes:["cool_ambient","tropical"]})]);
    const getRows=async()=> (await db.query("select g.id,g.name,g.category,g.content,g.content_en,g.source,g.section_id,g.is_active,c.content_zh,c.content_en as member_en,f.filters from public.guide_entries g left join private.guide_member_content c on g.id=c.guide_id left join private.guide_member_filters f on g.id=f.guide_id order by g.name")).rows;
    const before=await getRows();
    await db.exec(sql);
    const after=await getRows();
    assert.equal(after.length,before.length+added.length);
    for (const old of before) {
      const current=after.find(x=>x.id===old.id);
      assert.ok(current);
      for(const key of ["name","category","source","section_id","content","content_en","is_active"]) assert.deepEqual(current[key],old[key]);
      if(old.content_zh) {
        assert.deepEqual(current.content_zh.sections,old.content_zh.sections);
        assert.deepEqual(current.member_en.sections,old.member_en.sections);
        assert.deepEqual(current.content_zh.parameters.slice(0,old.content_zh.parameters.length),old.content_zh.parameters);
        assert.deepEqual(current.member_en.parameters.slice(0,old.member_en.parameters.length),old.member_en.parameters);
        assert.equal(current.filters.other_key,"keep");
      }
      if(old.category!=="insect_fish") assert.deepEqual(current,old);
    }
    for(const row of added) {
      const current=after.find(x=>x.name===row.n);
      assert.deepEqual(current.content,{});
      assert.deepEqual(current.content_en,{});
      assert.ok(current.content_zh.parameters.length && current.member_en.parameters.length);
      assert.deepEqual(current.filters,row.f);
    }
    assert.deepEqual(after.find(x=>x.name==="米虾").filters.temperature_regimes,["cool_ambient"]);
    await db.exec(sql);
    assert.deepEqual(await getRows(),after);
  } finally { await db.close(); }
});
