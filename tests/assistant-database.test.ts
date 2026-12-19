import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createDatabase, queryAs, USER_A, USER_B } from "../eval/db";

let db: PGlite;
beforeAll(async () => {
  db = await createDatabase();
});
afterAll(async () => {
  await db?.close();
});
beforeEach(async () => {
  await db.exec(`
    truncate auth.users, public.ai_assistant_budget cascade;
    insert into auth.users values ('${USER_A}'), ('${USER_B}');
  `);
});

const consume = async (userId: string, kind = "ask", userLimit = 2, siteLimit = 3) =>
  (
    await db.query<{ allowed: boolean; used: number; reason: string }>(
      "select * from public.consume_ai_assistant_attempt($1, $2, $3, $4)",
      [userId, kind, userLimit, siteLimit],
    )
  ).rows[0];

describe("assistant limits", () => {
  it("limits each user, and counts the two features separately", async () => {
    expect(await consume(USER_A)).toMatchObject({ allowed: true, used: 1 });
    expect(await consume(USER_A)).toMatchObject({ allowed: true, used: 2 });
    expect(await consume(USER_A)).toMatchObject({ allowed: false, reason: "user_limit" });
    expect(await consume(USER_A, "jd_match")).toMatchObject({ allowed: true, used: 1 });
  });

  it("stops everyone at the site limit", async () => {
    for (const user of [USER_A, USER_A, USER_B]) await consume(user);
    expect(await consume(USER_B)).toMatchObject({ allowed: false, reason: "site_limit" });
  });

  it("leaves the existing match allowance alone", async () => {
    await consume(USER_A);
    const { rows } = await db.query("select * from public.ai_daily_usage");
    expect(rows).toEqual([]);
  });
});

describe("assistant tables", () => {
  it("cannot be read, written or called by a signed-in user", async () => {
    for (const sql of [
      "select * from public.ai_assistant_events",
      "select * from public.ai_assistant_usage",
      "update public.ai_assistant_usage set attempts = 0",
      "select * from public.ai_assistant_budget",
      `select * from public.consume_ai_assistant_attempt('${USER_A}', 'ask', 99, 99)`,
    ]) {
      await expect(queryAs(db, USER_A, sql)).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("has no column for prompts, CV text, job descriptions or answers", async () => {
    const { rows } = await db.query<{ column_name: string }>(
      "select column_name from information_schema.columns where table_name = 'ai_assistant_events' and data_type in ('text', 'jsonb') order by 1",
    );
    expect(rows.map((row) => row.column_name)).toEqual(["comment", "kind", "model", "outcome", "prompt_version", "question", "status", "tool_calls"]);
  });
});
