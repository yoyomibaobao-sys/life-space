// Isolated browser smoke: no production account, DB or external image access.
import { build } from "esbuild";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const chrome = process.env.CHROME_PATH || (process.platform === "win32" ? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" : "chromium");
const mocks = {
  "@/components/experience-card/PublicExperienceFeed.module.css": "export default {}",
  "@/components/navigation/InternalLink": "export default function Link(){return null}",
  "@/components/archive-detail/GuardedRecordImage": "import React from 'react'; export default function Image(props){const {fallbackSrc,...rest}=props;return <img {...rest}/>}",
  "@/lib/i18n/useLanguage": "export const useLanguage=()=>({language:'zh',t:{experience:{}}})",
  "@/components/ui/WebCards": "export const useWeb=()=>false",
  "@/lib/experience-card-video": "export const buildExperienceCardVideoScenes=()=>[];export const getExperienceCardVideoDuration=()=>0",
  "@/lib/cloud-archive-detail": "export const loadCompleteProjectPlaybackRecords=async()=>{throw Error('cloud must not be used in this smoke')}",
};
const result = await build({
  stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
    import React, {useState} from "react"; import {createRoot} from "react-dom/client";
    import {ProjectRecordPlayback} from "./components/experience-card/PublicExperiencePlayer";
    const image = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='30'%3E%3Crect width='20' height='30' fill='green'/%3E%3C/svg%3E";
    const records = [{id:"a",cycle_id:"one",note:"普通记录",record_time:"2026-12-01T12:00:00Z",visibility:"public",status_tag:null,media:[{id:"image",type:"image",display_url:image,display_thumb_url:image}]},
    {id:"b",cycle_id:"two",note:"没有照片的纯文字记录",record_time:"2026-12-02T12:00:00Z",visibility:"public",status_tag:null,media:[]}];
    const cycles=[{id:"one",cycle_no:2,started_at:"2026-12-01T12:00:00Z",status:"active"},{id:"two",cycle_no:1,started_at:"2026-12-02T12:00:00Z",status:"ended"}];
    function App(){const [open,setOpen]=useState(true);return open?<ProjectRecordPlayback archive={{id:"a",title:"阳台蓝莓",created_at:"2026-12-01T12:00:00Z",user_id:"mock",category:"plant",is_public:true}} records={records} cycles={cycles} cycleEnabled owner={false} language="zh" onClose={()=>setOpen(false)}/>:<p id="closed">closed</p>}
    createRoot(document.getElementById("root")).render(<App/>);
    const sleep=ms=>new Promise(r=>setTimeout(r,ms));const assert=(ok,label)=>{if(!ok)throw Error(label)};
    (async()=>{await sleep(300);let dialog=document.querySelector("dialog");
      assert(dialog?.open,"dialog opened");
      assert(dialog.innerText.includes("1/1"),"image counter");
      const progress=()=>dialog.querySelector("input[type=range]");
      dialog.querySelectorAll('button[aria-label="播放"]')[1].click();await sleep(500);
      assert(Number(progress().value)>0,"time advances");
      dialog.querySelector('button[aria-label="暂停"]').click();await sleep(100);
      const at=Number(progress().value);
      dialog.querySelector('button[aria-label="全屏"]').click();await sleep(150);
      assert(dialog.querySelector('button[aria-label="退出全屏"]'),"fullscreen toggled");
      assert(Number(progress().value)===at,"fullscreen preserves playback position");
      dialog.querySelector('button[aria-label="退出全屏"]').click();await sleep(80);
      const select=dialog.querySelector("select");select.value="two";select.dispatchEvent(new Event("change",{bubbles:true}));await sleep(150);
      assert(dialog.innerText.includes("没有照片的纯文字记录"),"text-only scene visible");
      assert(!dialog.querySelector('[aria-label="图片进度"]'),"no image counter on text-only period");
      assert(dialog.querySelector('[aria-label="页数进度"]')?.innerText === "1/1","text-only scene counts as a page");
      assert(Number(progress().value)===0 && Number(progress().max)>0,"period resets but text occupies time");
      dialog.querySelector('button[aria-label="关闭播放器"]').click();await sleep(100);
      assert(document.querySelector("#closed"),"modal exits");
      document.body.dataset.result="PASS";
    })().catch(e=>{document.body.dataset.result="FAIL";document.body.append(e.message)});
  ` },
  bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic", loader: { ".css": "empty" },
  plugins: [{ name: "isolated-mocks", setup(builder) {
    builder.onResolve({ filter: /^@\// }, args => args.path in mocks ? { path: args.path, namespace: "mock" } : undefined);
    builder.onLoad({ filter: /.*/, namespace: "mock" }, args => ({ contents: mocks[args.path], loader: "tsx", resolveDir: process.cwd() }));
  } }],
});
const directory = await mkdtemp(join(tmpdir(), "lifespace-player-smoke-"));
const server = createServer((req,res) => {
  if (req.url === "/app.js") { res.setHeader("Content-Type","text/javascript"); return res.end(result.outputFiles[0].contents); }
  res.setHeader("Content-Type","text/html"); res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script src="/app.js"></script>');
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
try {
  const url = `http://127.0.0.1:${server.address().port}`;
  const child = spawn(chrome, ["--headless","--disable-gpu","--no-first-run","--no-default-browser-check",`--user-data-dir=${directory}`,"--window-size=393,800","--virtual-time-budget=5000","--dump-dom",url], {windowsHide:true});
  let html="",stderr="";
  child.stdout.on("data",data=>html+=data);
  child.stderr.on("data",data=>stderr+=data);
  const code=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{child.kill();reject(Error("browser smoke timeout"))},30000);child.once("error",err=>{clearTimeout(timer);reject(err)});child.once("exit",code=>{clearTimeout(timer);resolve(code)});});
  assert.equal(code,0,stderr.slice(-2000));assert.match(html,/data-result="PASS"/,html.slice(-2500));
  console.log("Project playback browser smoke: PASS (open/play/pause/fullscreen/period/text/close)");
} finally { server.close(); await rm(directory, {recursive:true,force:true,maxRetries:5,retryDelay:100}); }
