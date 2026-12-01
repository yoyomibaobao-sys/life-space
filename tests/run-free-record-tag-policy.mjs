import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const name = "lifespace-tag-rls-" + randomUUID().slice(0,8);
const sql = readFileSync(new URL("./fixtures/free-record-tag-policy.sql",import.meta.url),"utf8");
const migration = readFileSync(new URL("../supabase/migrations/20261201005718_free_private_record_tag_writes.sql",import.meta.url),"utf8");
const fixture = sql.replace("-- MIGRATION UNDER TEST",migration);
function docker(args,input) {
  const r=spawnSync("docker",args,{encoding:"utf8",input,timeout:60000});
  if (r.status!==0) throw new Error((r.stderr||r.stdout||String(r.error)).trim());
  return r.stdout;
}
docker(["run","--rm","-d","--network","none","--name",name,"-e","POSTGRES_HOST_AUTH_METHOD=trust","postgres:17.11"]);
try {
  let ready=false;
  for(let i=0;i<40;i++){
    if(spawnSync("docker",["exec",name,"pg_isready","-U","postgres"],{stdio:"ignore"}).status===0){ready=true;break;}
    await delay(500);
  }
  if(!ready)throw new Error("Isolated PostgreSQL did not start");
  const result=spawnSync("docker",["exec","-i",name,"psql","-U","postgres","-v","ON_ERROR_STOP=1","-X","-q"],{input:fixture,encoding:"utf8",timeout:60000});
  console.log(result.stdout);
  console.log(result.stderr);
  if(result.status!==0)throw new Error("RLS fixture failed");
} finally {
  docker(["rm","-f",name]);
}
