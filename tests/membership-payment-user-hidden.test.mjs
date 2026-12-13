import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";

test("only owners can hide canceled orders and later settlement remains visible", async()=>{
  const db=new PGlite();
  const a="00000000-0000-4000-8000-000000000001", b="00000000-0000-4000-8000-000000000002";
  const own="00000000-0000-4000-8000-000000000011", foreign="00000000-0000-4000-8000-000000000012", open="00000000-0000-4000-8000-000000000013";
  try {
    await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
    create table public.membership_payments(id uuid primary key,user_id uuid not null references auth.users(id),status text,amount integer);
    alter table public.membership_payments enable row level security;grant select on public.membership_payments to authenticated;
    create policy payment_owner on public.membership_payments for select to authenticated using(user_id=auth.uid());
    insert into auth.users values ('${a}'),('${b}');insert into membership_payments values ('${own}','${a}','canceled',64),('${foreign}','${b}','canceled',64),('${open}','${a}','pending_payment',64);`);
    await db.exec(await readFile(new URL("../supabase/migrations/20261211075141_membership_payment_user_hidden.sql",import.meta.url),"utf8"));
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${a}',false);`);
    const visible=async()=> (await db.query("select id from public.my_visible_membership_payments order by id")).rows.map(row=>row.id);
    assert.deepEqual(await visible(),[own,open]);
    await assert.rejects(db.exec(`insert into membership_payment_hidden(order_id,user_id) values ('${foreign}','${a}')`));
    await assert.rejects(db.exec(`insert into membership_payment_hidden(order_id,user_id) values ('${open}','${a}')`));
    await assert.rejects(db.exec(`insert into membership_payment_hidden(order_id,user_id) values ('${own}','${b}')`));
    await db.exec(`insert into membership_payment_hidden(order_id,user_id) values ('${own}','${a}')`);
    assert.deepEqual(await visible(),[open]);
    await assert.rejects(db.exec(`delete from membership_payments where id='${own}'`));
    await db.exec(`reset role; update membership_payments set status='confirmed' where id='${own}'; set role authenticated;`);
    assert.deepEqual(await visible(),[own,open]);
    await db.exec(`select set_config('request.jwt.claim.sub','${b}',false)`);
    assert.deepEqual(await visible(),[foreign]);
    assert.equal((await db.query("select * from membership_payment_hidden")).rows.length,0);
    await db.exec("reset role;set role anon");
    await assert.rejects(db.query("select * from public.my_visible_membership_payments"));
  }finally{await db.close()}
});
