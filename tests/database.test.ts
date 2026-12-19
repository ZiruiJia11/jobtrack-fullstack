import { readFile } from "node:fs/promises";

import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Runs the real schema files on an in-process Postgres. Only the parts Supabase
// normally provides (roles, auth.users, auth.uid) are stubbed. PGlite has one
// connection, so these tests cover the rules, not concurrent lock behaviour.
let db: PGlite;
const alice = "11111111-1111-4111-8111-111111111111";
const bob = "22222222-2222-4222-8222-222222222222";
const bobApp = "33333333-3333-4333-8333-333333333333";

async function asUser<T>(userId: string, sql: string) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('test.uid', $1, true)", [userId]);
    await tx.exec("set local role authenticated");
    return tx.query<T>(sql);
  });
}

async function consume(userId: string) {
  const { rows } = await db.query<{ allowed: boolean; used: number; reason: string }>(
    "select * from public.consume_ai_match_attempt($1)",
    [userId],
  );
  return rows[0];
}

beforeAll(async () => {
  db = await PGlite.create({ extensions: { pgcrypto } });
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  `);
  await db.exec(await readFile("supabase-schema.sql", "utf8"));
  await db.exec(await readFile("sql/ai-usage-limits.sql", "utf8"));
});
afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  await db.exec(`
    truncate auth.users, public.ai_daily_budget cascade;
    insert into auth.users values ('${alice}'), ('${bob}');
    insert into public.applications (id, user_id, company) values ('${bobApp}', '${bob}', 'Bob Ltd');
    insert into public.applications (user_id, company) values ('${alice}', 'Alice Ltd');
  `);
});

describe("row-level security", () => {
  it("shows users only their own applications", async () => {
    const { rows } = await asUser<{ company: string }>(alice, "select company from public.applications");
    expect(rows).toEqual([{ company: "Alice Ltd" }]);
  });

  it("blocks creating a record for someone else", async () => {
    const insert = asUser(alice, `insert into public.applications (user_id) values ('${bob}')`);
    await expect(insert).rejects.toMatchObject({ code: "42501" });
  });

  it("blocks taking over a record by upserting its id", async () => {
    const upsert = asUser(
      alice,
      `insert into public.applications (id, user_id) values ('${bobApp}', '${alice}')
       on conflict (id) do update set user_id = excluded.user_id`,
    );
    await expect(upsert).rejects.toMatchObject({ code: "42501" });
  });

  it("does not update or delete another user's record", async () => {
    await asUser(alice, `update public.applications set company = 'x' where id = '${bobApp}'`);
    await asUser(alice, `delete from public.applications where id = '${bobApp}'`);
    const { rows } = await db.query("select company from public.applications where id = $1", [bobApp]);
    expect(rows).toEqual([{ company: "Bob Ltd" }]);
  });
});

describe("AI allowance", () => {
  it("allows two attempts per user per day", async () => {
    expect(await consume(alice)).toMatchObject({ allowed: true, used: 1 });
    expect(await consume(alice)).toMatchObject({ allowed: true, used: 2 });
    expect(await consume(alice)).toMatchObject({ allowed: false, used: 2, reason: "user_limit" });
    expect(await consume(bob)).toMatchObject({ allowed: true, used: 1 });
  });

  it("stops everyone at the site-wide limit", async () => {
    await consume(alice);
    await db.exec("update public.ai_daily_budget set attempts = 20");
    expect(await consume(bob)).toMatchObject({ allowed: false, reason: "site_limit" });
  });

  it("cannot be called or reset by a signed-in user", async () => {
    const call = asUser(alice, `select * from public.consume_ai_match_attempt('${alice}')`);
    await expect(call).rejects.toMatchObject({ code: "42501" });
    const reset = asUser(alice, "update public.ai_daily_usage set attempts = 0");
    await expect(reset).rejects.toMatchObject({ code: "42501" });
  });
});
