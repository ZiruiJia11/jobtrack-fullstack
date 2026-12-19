import { readFile } from "node:fs/promises";
import path from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

import { applicationFromRow, type ApplicationRow } from "../src/lib/assistant/applications";

export const EVAL_TODAY = "2026-06-15"; // a Monday
export const USER_A = "aaaaaaaa-0000-4000-8000-000000000001";
export const USER_B = "bbbbbbbb-0000-4000-8000-000000000002";

const read = (file: string) => readFile(path.join(process.cwd(), file), "utf8");

/**
 * An in-process Postgres with the app's real SQL files. Only the parts Supabase
 * provides (roles, auth.users, auth.uid) are stubbed, so the row-level security
 * policies being tested are the real ones.
 */
export async function createDatabase() {
  const db = await PGlite.create({ extensions: { pgcrypto } });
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
  for (const file of ["supabase-schema.sql", "sql/ai-usage-limits.sql", "sql/ai-assistant.sql"]) await db.exec(await read(file));
  return db;
}

/** Runs one query as a signed-in user, so row-level security applies. */
export async function queryAs<T>(db: PGlite, userId: string, sql: string, params: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('test.uid', $1, true)", [userId]);
    await tx.exec("set local role authenticated");
    return (await tx.query<T>(sql, params)).rows;
  });
}

const INTERVIEWED = ["Interview", "Take-home", "Final", "Offer"];

async function seedUser(db: PGlite, userId: string, file: string) {
  await db.query("insert into auth.users values ($1)", [userId]);
  const lines = (await read(file)).split(/\r?\n/).filter((line) => line && !line.startsWith("#"));
  for (const [index, line] of lines.entries()) {
    const [company, role, category, status, source, applied, followUp, notes] = line.split("|");
    const id = `${userId.slice(0, 8)}-1111-4111-8111-${String(index + 1).padStart(12, "0")}`;
    const daysAfterApplying = (days: number) =>
      new Date(Date.parse(`${applied}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
    const payload = {
      id, company, role, category, status, source, notes,
      appliedDate: applied,
      followUpDate: followUp,
      screenDate: status === "Screening" || INTERVIEWED.includes(status) ? daysAfterApplying(5) : "",
      interviewDate: INTERVIEWED.includes(status) ? daysAfterApplying(10) : "",
      finalDate: status === "Final" ? daysAfterApplying(20) : "",
      decisionDate: ["Offer", "Rejected", "Withdrawn"].includes(status) ? daysAfterApplying(25) : "",
      jobDescription: `Fictional ${role} role at ${company}. The team is looking for someone who communicates clearly.`,
    };
    await db.query(
      `insert into public.applications (id, user_id, company, role, category, status, applied_date, follow_up_date, payload)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [id, userId, company, role, category, status, applied || null, followUp || null, JSON.stringify(payload)],
    );
  }
}

/** The main user's 60 applications, and 4 that belong to someone else. */
export async function createSeededDatabase() {
  const db = await createDatabase();
  await seedUser(db, USER_A, "eval/data/applications.psv");
  await seedUser(db, USER_B, "eval/data/other-user.psv");
  return db;
}

/**
 * Stands in for loadOwnApplications, which needs a Supabase server. It has no
 * user_id filter on purpose: row-level security alone must do the isolation.
 */
export async function loadAs(db: PGlite, userId: string) {
  const rows = await queryAs<ApplicationRow>(
    db,
    userId,
    `select id, company, role, category, status, applied_date::text, follow_up_date::text, payload
     from public.applications order by id`,
  );
  return rows.map(applicationFromRow);
}
