// A local stand-in for Supabase, used only by the browser tests. Data lives in
// an in-process Postgres that runs the app's real SQL files, so row-level
// security applies to writes made as a user. Everything in it is fictional.
import http from "node:http";

import { createSeededDatabase, queryAs, USER_A, USER_B } from "../eval/db";
import fixture from "../public/demo-fixture.json";
import { OTHER_EMAIL, SUPABASE_PORT } from "./settings";

const db = await createSeededDatabase();
await db.exec("create table public.e2e_seed as select * from public.applications");
const users = [
  { id: USER_A, email: fixture.email },
  { id: USER_B, email: OTHER_EMAIL },
].map((user) => ({
  ...user,
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
}));

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const COLUMNS = ["id", "user_id", "company", "role", "category", "status", "applied_date", "follow_up_date", "payload", "updated_at"];
const SELECT = `select id, user_id, company, role, category, status, applied_date::text, follow_up_date::text, payload, updated_at
  from public.applications`;
const UPSERT = `insert into public.applications (${COLUMNS.join(", ")})
  values (${COLUMNS.map((_, index) => `$${index + 1}`).join(", ")})
  on conflict (id) do update set ${COLUMNS.slice(1).map((column) => `${column} = excluded.${column}`).join(", ")}`;

/** The signed-in user's id, or null for the service role key. */
function userIdFrom(authorization = "") {
  try {
    return JSON.parse(Buffer.from(authorization.split(".")[1], "base64url").toString()).sub as string;
  } catch {
    return null;
  }
}

async function handle(method: string, url: URL, body: string, userId: string | null): Promise<[number, unknown]> {
  const equals = (name: string) => url.searchParams.get(name)?.replace(/^eq\./, "");

  if (url.pathname === "/reset") {
    await db.exec("delete from public.applications; insert into public.applications select * from public.e2e_seed;");
    return [200, {}];
  }
  if (url.pathname === "/auth/v1/token") {
    const { email, password } = JSON.parse(body);
    const user = users.find((item) => item.email === email);
    if (!user || password !== fixture.password) {
      return [400, { error_code: "invalid_credentials", msg: "Invalid login credentials" }];
    }
    const expires_at = Math.floor(Date.now() / 1000) + 36_000;
    const access_token = [
      encode({ alg: "HS256", typ: "JWT" }),
      encode({ sub: user.id, exp: expires_at, aud: user.aud, role: user.role }),
      "c2lnbmF0dXJl",
    ].join(".");
    return [200, { access_token, token_type: "bearer", expires_in: 36_000, expires_at, refresh_token: "unused", user }];
  }
  if (url.pathname === "/auth/v1/user") {
    const user = users.find((item) => item.id === userId);
    return user ? [200, user] : [401, { message: "Invalid token" }];
  }
  if (url.pathname === "/auth/v1/logout") return [200, {}];

  if (url.pathname === "/rest/v1/applications") {
    if (method === "GET") {
      const rows = userId ? await queryAs(db, userId, SELECT) : (await db.query(SELECT)).rows;
      return [200, (rows as { user_id: string }[]).filter((row) => row.user_id === equals("user_id"))];
    }
    if (method === "POST") {
      for (const row of [JSON.parse(body)].flat()) {
        const values = COLUMNS.map((column) => (column === "payload" ? JSON.stringify(row[column]) : row[column]));
        if (userId) await queryAs(db, userId, UPSERT, values);
        else await db.query(UPSERT, values);
      }
      return [201, null];
    }
    if (method === "DELETE") {
      await db.query("delete from public.applications where user_id = $1 and id = $2", [equals("user_id"), equals("id")]);
      return [200, []];
    }
  }
  return [404, { message: `The browser-test Supabase has no ${method} ${url.pathname}` }];
}

http
  .createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const url = new URL(request.url || "/", "http://localhost");
    let status = 200;
    let value: unknown = {};
    if (request.method !== "OPTIONS" && url.pathname !== "/ready") {
      try {
        [status, value] = await handle(
          request.method || "GET",
          url,
          Buffer.concat(chunks).toString(),
          userIdFrom(request.headers.authorization),
        );
      } catch (error) {
        console.error(request.method, url.pathname, error);
        [status, value] = [500, { message: String(error) }];
      }
    }
    response.writeHead(status, {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": request.headers["access-control-request-headers"] || "*",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    });
    response.end(value === null ? undefined : JSON.stringify(value));
  })
  .listen(SUPABASE_PORT, "127.0.0.1", () => console.log("Browser-test Supabase is ready"));
