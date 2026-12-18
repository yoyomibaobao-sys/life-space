import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
const bundle = await build({entryPoints:["lib/server/mutation-origin.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {isValidMutationOrigin} = await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const request = (target, origin, host) => new Request(target,{headers:{...(origin ? {origin} : {}),...(host ? {host} : {})}});
test("development wildcard bind accepts matching loopback Host and Origin",()=>{
  assert.equal(isValidMutationOrigin(request("http://0.0.0.0:3100/api","http://localhost:3100","localhost:3100"),true),true);
  assert.equal(isValidMutationOrigin(request("http://0.0.0.0:3100/api","http://127.0.0.1:3100","127.0.0.1:3100"),true),true);
});
test("wildcard exception never applies in production or for cross-origin requests",()=>{
  const target="http://0.0.0.0:3100/api";
  assert.equal(isValidMutationOrigin(request(target,"http://localhost:3100","localhost:3100")),false);
  assert.equal(isValidMutationOrigin(request(target,"http://localhost:3000","localhost:3100"),true),false);
  assert.equal(isValidMutationOrigin(request(target,"http://localhost:3100","127.0.0.1:3100"),true),false);
  assert.equal(isValidMutationOrigin(request(target,"http://evil.example:3100","evil.example:3100"),true),false);
  assert.equal(isValidMutationOrigin(request("https://life-space.uk/api","https://other.example","life-space.uk"),false),false);
  assert.equal(isValidMutationOrigin(request("https://life-space.uk/api","https://life-space.uk","life-space.uk"),false),true);
});
