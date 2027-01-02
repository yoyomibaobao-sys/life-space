import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";

test("offline counters retain confirmed values and isolate users and projects",()=>{
  const source = readFileSync("lib/owner-project-counts.ts","utf8");
  const code = ts.transpileModule(source, {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  const api = {}, storage = new Map();
  let scope;
  new Function("require","exports","localStorage",code)(
    ()=>({createContext:()=>null,useContext:()=>scope}),api,
    {getItem:key=>storage.get(key),setItem:(key,val)=>storage.set(key,val),removeItem:key=>storage.delete(key)});
  const rows = [{id:"first",view_count:123},{id:"second",view_count:0}];
  api.mergeCounts("owner",rows,new Map([["first",4]]));
  api.mergeCounts("owner",[{id:"first",view_count:null}]);
  scope={owner:"owner",counts:api.readCounts("owner")};
  assert.deepEqual(api.useOwnerCounts("owner","first"),{views:123,followers:4});
  assert.deepEqual(api.useOwnerCounts("owner","second"),{views:0,followers:0});
  assert.equal(api.useOwnerCounts("other","first"),undefined);
  assert.equal(api.useOwnerCounts("owner",null),undefined);
  assert.equal(api.readCounts("other").size,0);
  api.clearCounts("owner");
  assert.equal(api.readCounts("owner").size,0);
});
