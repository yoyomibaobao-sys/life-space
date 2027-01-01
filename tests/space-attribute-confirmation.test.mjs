import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import * as jsx from "react/jsx-runtime";

const read = p => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
function compile(src, imports) {
  const result = {};
  const js = ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  new Function("exports","require",js)(result, name => imports[name]);
  return result;
}

test("space refresh reads each store once, isolates project rows, and ignores old online previews",async()=>{
  const db = read("lib/local-offline-db.ts");
  const reads = [];
  const source = db.slice(db.indexOf("async function readSpaceRows("),db.indexOf("export async function listVisibleLocalArchiveSummaries("));
  const api = compile(`
    const ARCHIVE_STORE="archives", RECORD_STORE="records", IMAGE_STORE="images";
    const getAllRows=require("rows");
    const listVisibleLocalArchiveSummaries=(owner,options,batch)=>batch;
    const listVisibleCloudOfflineArchiveSummaries=(owner,batch)=>batch;
    const listPendingCloudSyncSummaries=(owner,batch)=>batch;
    ${source}
  `,{rows:async (name,snapshot)=>{assert.equal(snapshot,true); reads.push(name);return [{archive_id:"a"},{archive_id:"b"}]}});
  const owner = {userId:"one",snapshotOnly:true};
  const reader = api.createSpaceReader(owner);
  const data = await reader.listVisibleLocalArchiveSummaries(owner);
  assert.equal(await reader.listVisibleCloudOfflineArchiveSummaries(owner),data);
  assert.equal(await reader.listPendingCloudSyncSummaries(owner),data);
  assert.throws(()=>reader.listPendingCloudSyncSummaries({userId:"two"}));
  assert.deepEqual(reads,["archives","records","images"]);
  assert.deepEqual(data.recordsFor("a"),[{archive_id:"a"}]);
  assert.deepEqual(data.imagesFor("b"),[{archive_id:"b"}]);
  assert.deepEqual(data.imagesFor("deleted"),[]);
  const shell=read("mobile-offline-src/main.tsx");
  assert.doesNotMatch(shell,/renderOfflineDetail\(true\)/);
  assert.match(shell,/item\.local_role === "cloud-offline-cache"\) \{\s*setScreen\(\{ kind: "cloud-detail", archiveId: item.source_cloud_archive_id/);
  assert.match(shell,/detail\?\.archive.id !== screen.archiveId/);
});

test("editing requires confirmation, does not save on blur or switch rows and stages guides",async()=>{
  let index=0;
  const states=[], saves=[];
  const hooks={useState(initial){const i=index++;if(!(i in states)) states[i]=initial;return [states[i],value=>states[i]=value]},
    useEffect(){},useMemo:fn=>fn(),useRef:value=>({current:value})};
  const Selector=()=>null;
  const InlineEditor=compile(read("components/archive/InlineAttributeEditor.tsx"),{"react/jsx-runtime":jsx,"@/components/ui/UiIcon":{default:()=>null}}).default;
  const Header=compile(read("components/archive-ui/ArchiveDetailHeaderView.tsx"),{
    "@/components/archive/InlineAttributeEditor":{default:InlineEditor},
    react:hooks,"react/jsx-runtime":jsx,
    "@/lib/i18n/useLanguage":{useLanguage:()=>({language:"zh",t:{archive:{},cancel:"取消"}})},
    "@/lib/archive-categories":{archiveCategoryOptions:[]},
    "@/lib/system-name-candidates":{filterSystemNameCandidates:(_,q)=>q==="茶花王"?[]:[{label:"茶花"}],resolveExactSystemNameCandidate:()=>null},
    "@/components/archive/SystemNameSelector":{default:Selector},
  }).default;
  function render(){
    index=0;
    const nodes=[];
    function visit(node){
      if(Array.isArray(node))node.forEach(visit);
      else if(node?.type===InlineEditor)visit(InlineEditor(node.props));
      else if(node?.props){nodes.push(node);visit(node.props.children)}
    }
    visit(Header({project:{category:"plant"},profileAlwaysOpen:true,showPageChrome:false,
      profileRows:[{label:"项目",field:"title"},{label:"指引",field:"systemName"}],
      profileEditor:{values:{title:"A",systemName:"樱桃"},onSaveField:async change=>saves.push(change)}}));
    return {hint:nodes.find(n=>n.type===Selector)?.props.suggestionHint?.props.children,rows:nodes.filter(n=>n.props["data-attribute-row"]),get:type=>nodes.find(n=>n.type===type)?.props,
      click:label=>nodes.find(n=>n.type==="button"&&n.props["aria-label"]===label).props.onClick()};
  }
  render().rows[0].props.onClick();
  const input=render().get("input");
  input.onChange({target:{value:"B"}});
  assert.equal(input.onBlur,undefined);
  render().rows[1].props.onClick();
  assert.equal(render().get("input").value,"B");
  render().click("取消");
  render().rows[1].props.onClick();
  const selector=render().get(Selector);
  assert.equal(selector.panelStyle.position,"absolute");
  assert.equal(selector.allowCustom,false);
  assert.equal(selector.onBlur,undefined);
  selector.onSuggestionsOpenChange(true);
  assert.equal(render().get(Selector).value,"樱桃");
  assert.equal(render().get(Selector).suggestionsOpen,false);
  assert.equal(render().hint,undefined);
  selector.onChange("茶花王");
  assert.match(render().hint,/无匹配/);
  selector.onChange("樱桃");
  assert.equal(render().hint,undefined);
  assert.equal(render().get(Selector).suggestionsOpen,false);
  render().click("确认");
  assert.equal(saves.length,0);
  render().rows[1].props.onClick();
  render().get(Selector).onChange("茶");
  assert.equal(render().get(Selector).suggestionsOpen,true);
  render().get(Selector).onSelect({label:"茶花",id:"tea",category:"plant"});
  assert.equal(saves.length,0);
  render().click("确认");
  await Promise.resolve();
  assert.equal(saves[0].value.candidateId,"tea");
  render().rows[1].props.onClick();
  render().get(Selector).onChange("茶花王");
  render().click("确认");
  assert.equal(saves[1].value.name,"茶花王");
  assert.equal(saves[1].value.isNewCandidate,true);
});
