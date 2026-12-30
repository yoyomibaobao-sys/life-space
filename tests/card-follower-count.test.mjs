import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

const root = fileURLToPath(new URL("../", import.meta.url));
const bundle = await build({
  stdin: { contents: 'export { default as Meta } from "@/components/ui/ProjectMetaLine"; export { default as Summary } from "@/components/experience-card/ExperienceCardSummary";', resolveDir: root },
  alias: { "@": root }, bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic",
  packages: "external", loader: { ".module.css": "empty" },
  plugins: [{ name: "fixture", setup(b) {
    b.onResolve({filter: /\/(useLanguage|CompactActivityTime|InternalLink|WebCards)$/}, args => ({path: args.path, namespace: "mock"}));
    b.onLoad({filter: /.*/, namespace: "mock"}, () => ({contents:
      'export function useLanguage(){return {language:"zh",t:{meta:{follows:"关注",record_suffix:"条",day_suffix:"天"},experience:{follow_count:"关注"}}}} export const useWeb=()=>false; export default function Link({children}){return children??null}'
    }));
  }}],
});
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
const mod = {};
new Function("module","require",bundle.outputFiles[0].text)(mod,createRequire(import.meta.url));
const {Meta,Summary} = mod.exports;
const render = (component, props) => renderToStaticMarkup(createElement(component, props));

test("cards put the follow count before the person; detail retains its icon order", () => {
  for (const count of [0,1,23]) {
    const label = new RegExp('aria-label="关注 '+count+'"[^>]*>'+count+'<svg');
    const card = render(Meta,{cardFollowerCount:true,followerCount:count,recordCount:4,durationDays:69,compactProjectStats:true,order:["follow","record","duration"]});
    assert.match(card,label);
    assert.match(card,/<\/svg>.*4条.*69天/);
    assert.match(render(Summary,{item:{bookmarkCount:count,title:"test"},gallery:true}),label);
    assert.ok(render(Meta,{followerCount:count}).includes("</svg>"+count+"</span>"));
  }
});

test("project details keep the default and discovery cards opt in", () => {
  const src = path => readFileSync(root+"components/"+path+".tsx","utf8");
  assert.match(src("discover/DiscoverProjectCard"), /<FeedProjectContent[^>]*followers=\{item\.follower_count\}/);
  assert.match(src("project/FeedProjectContent"), /<ProjectMetaLine[^>]*cardFollowerCount/);
  assert.doesNotMatch(src("archive-ui/ArchiveProjectDetailView"), /cardFollowerCount/);
});
