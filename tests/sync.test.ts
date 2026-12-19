import { readFile } from "node:fs/promises";
import { runInContext } from "node:vm";

import { JSDOM } from "jsdom";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/script", () => ({ default: () => null }));

import Page from "@/app/page";

// Loads the shipped public/app.js into the real page markup, signed in as one
// user, with an in-memory server behind fetch.
type App = {
  id: string;
  company: string;
  updatedAt: string;
  interviewDate?: string;
  statusHistory?: Array<{ status: string }>;
};

const userId = "11111111-1111-4111-8111-111111111111";
const source = await readFile("public/app.js", "utf8");
const markup = renderToStaticMarkup(createElement(Page));
const app = (id: string, updatedAt: string, company = id): App => ({ id, updatedAt, company });
const synced = { initialized: true, dirty: {}, deleted: [] as string[] };

let dom: JSDOM;
let server: Map<string, App>;
let online: boolean;
let deviceOffline: boolean;
let posts: string[][];
let duringSave: null | (() => void);

async function fakeFetch(path: string, init: RequestInit = {}) {
  if (!online) throw new Error("offline");
  const url = new URL(path, "http://localhost");
  const reply = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
  if (url.pathname !== "/api/applications") return reply({});
  if (init.method === "POST") {
    const { applications } = JSON.parse(String(init.body)) as { applications: App[] };
    posts.push(applications.map((item) => item.company));
    duringSave?.();
    applications.forEach((item) => server.set(item.id, item));
  } else if (init.method === "DELETE") {
    server.delete(url.searchParams.get("id")!);
  }
  return reply({ applications: [...server.values()].map((item) => ({ id: item.id, payload: item })) });
}

const run = <T>(code: string) => runInContext(code, dom.getInternalVMContext()) as T;
const visible = () => run<string[]>("applications.map((item) => item.company)");
const pending = () => run<number>("pendingChangeCount()");
const settled = () =>
  vi.waitFor(() => {
    const text = run<string>("els.syncStatus.textContent");
    const busy = run<boolean>("Boolean(syncInFlight)");
    if (busy || !/All changes saved|Not synced|Sync error|Offline|Sign in to sync/.test(text)) throw new Error(`Still syncing: ${text}`);
  });

function edit(item: App) {
  run(`{
    const item = normalizeApplication(${JSON.stringify(item)});
    applications = [item, ...applications.filter((other) => other.id !== item.id)];
    markDirty(item);
    saveApplications();
  }`);
}

type BootOptions = { cached?: App[]; state?: object; savedSession?: boolean; tokenValid?: boolean };

async function boot({ cached = [], state, savedSession = false, tokenValid = true }: BootOptions = {}) {
  dom = new JSDOM(`<body>${markup}</body>`, {
    url: "http://localhost/",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const { window } = dom;
  window.localStorage.setItem(`jobtrack.applications.v2.${userId}`, JSON.stringify(cached));
  if (state) window.localStorage.setItem(`jobtrack.sync.v1.${userId}`, JSON.stringify(state));

  Object.defineProperty(window.navigator, "onLine", { get: () => !deviceOffline });
  const session = { access_token: "token", user: { id: userId, email: "me@example.com" } };
  if (savedSession) window.localStorage.setItem("sb-db-auth-token", JSON.stringify(session));
  const fail = async () => ({ data: null, error: new Error("offline") });
  const table = {
    select: () => ({ eq: () => ({ order: fail }) }),
    upsert: fail,
    delete: () => ({ eq: () => ({ eq: fail }) }),
  };
  Object.assign(window, {
    JOBTRACK_CONFIG: { supabaseUrl: "http://db", supabaseAnonKey: "key", adminEmails: ["admin@example.com"] },
    supabase: {
      createClient: () => ({
        auth: { getSession: async () => ({ data: { session: tokenValid ? session : null } }), onAuthStateChange: () => {} },
        from: () => table,
      }),
    },
    fetch: fakeFetch,
    scrollTo: () => {},
  });
  run(source);
  await settled();
}

beforeEach(() => {
  server = new Map();
  online = true;
  deviceOffline = false;
  posts = [];
  duringSave = null;
});
afterEach(() => {
  dom?.window.close();
});

describe("offline sync queue", () => {
  it("does not bring back a record deleted on another device", async () => {
    await boot({ cached: [app("gone", "2026-01-01")], state: synced });
    expect(visible()).toHaveLength(0);
    expect(posts).toEqual([]);
  });

  it("uploads an edit made offline the next time the app opens", async () => {
    server.set("a", app("a", "2026-01-01", "Old"));
    await boot({ cached: [app("a", "2026-01-02", "Edited")], state: { ...synced, dirty: { a: "2026-01-02" } } });
    expect(server.get("a")?.company).toBe("Edited");
    expect(pending()).toBe(0);
  });

  it("keeps the newer version when another device saved later", async () => {
    server.set("a", app("a", "2026-01-03", "Newer"));
    await boot({ cached: [app("a", "2026-01-02", "Stale")], state: { ...synced, dirty: { a: "2026-01-02" } } });
    expect([...visible()]).toEqual(["Newer"]);
    expect(posts).toEqual([]);
  });

  it("keeps a failed save queued, then sends it", async () => {
    await boot({ state: synced });
    online = false;
    edit(app("a", "2026-01-01"));
    await settled();
    expect(pending()).toBe(1);
    online = true;
    run("void scheduleSync()");
    await vi.waitFor(() => expect(pending()).toBe(0));
    expect(server.has("a")).toBe(true);
  });

  it("sends an edit made while a save is in flight", async () => {
    await boot({ state: synced });
    duringSave = () => {
      duringSave = null;
      edit(app("a", "2026-01-02", "Second"));
    };
    edit(app("a", "2026-01-01", "First"));
    await vi.waitFor(() => expect(posts).toEqual([["First"], ["Second"]]));
    await vi.waitFor(() => expect(pending()).toBe(0));
    expect(server.get("a")?.company).toBe("Second");
  });

  it("hides and finishes a delete that had not reached the server", async () => {
    server.set("a", app("a", "2026-01-01"));
    await boot({ state: { ...synced, deleted: ["a"] } });
    expect(visible()).toHaveLength(0);
    await vi.waitFor(() => expect(server.size).toBe(0));
  });

  it("rescues unsynced records from caches older than the queue", async () => {
    await boot({ cached: [app("legacy", "2026-01-01")] });
    expect(server.has("legacy")).toBe(true);
  });
});

describe("opening the app offline", () => {
  const locked = () => run<boolean>('els.appShell.classList.contains("app-locked")');

  it("shows this device's records, then syncs on reconnect", async () => {
    online = false;
    deviceOffline = true;
    server.set("b", app("b", "2026-01-01", "Other device"));
    await boot({ cached: [app("a", "2026-01-01", "Mine")], state: synced, savedSession: true });
    expect(locked()).toBe(false);
    expect([...visible()]).toEqual(["Mine"]);

    edit(app("a", "2026-01-02", "Edited offline"));
    await settled();
    expect(pending()).toBe(1);
    expect(locked()).toBe(false);

    online = true;
    deviceOffline = false;
    dom.window.dispatchEvent(new dom.window.Event("online"));
    await vi.waitFor(() => expect(server.get("a")?.company).toBe("Edited offline"));
    expect([...visible()].sort()).toEqual(["Edited offline", "Other device"]);
  });

  it("stays locked without a saved sign-in", async () => {
    await boot({ cached: [app("a", "2026-01-01")], state: synced, tokenValid: false });
    expect(locked()).toBe(true);
    expect(visible()).toHaveLength(0);
  });

  it("forgets the sign-in when signing out offline", async () => {
    deviceOffline = true;
    await boot({ cached: [app("a", "2026-01-01")], state: synced, savedSession: true });
    await run<Promise<void>>("signOut()");
    expect(locked()).toBe(true);
    expect(dom.window.localStorage.getItem("sb-db-auth-token")).toBeNull();
  });
});

describe("records saved by other people", () => {
  it("cannot add HTML or script links to the page", async () => {
    await boot({ state: synced });
    const html = '"><img class="injected" src="x">';
    const record = {
      id: html, company: html, role: html, category: html, source: html, status: html, appliedDate: html,
      followUpDate: html, notes: html, link: "javascript:alert(1)", jobDescription: html,
      cvFileName: html, cvFileData: "javascript:alert(1)", clFileName: html, clFileData: html,
      statusHistory: [{ status: html, date: html }],
    };
    const injected = () =>
      run<string>(`applications = [applicationFromRow({ id: "a", payload: ${JSON.stringify(record)} })];
        renderAll(); setPipelineView("board"); const board = els.boardView.innerHTML;
        setPipelineView("table"); openDetails(applications[0]);
        JSON.stringify({
          images: document.querySelectorAll("img.injected").length + (board.includes("<img") ? 1 : 0),
          scriptLinks: document.querySelectorAll('a[href^="javascript:"]').length,
          id: applications[0].id,
        })`);
    expect(JSON.parse(injected())).toEqual({ images: 0, scriptLinks: 0, id: "a" });
  });

  it("still links to ordinary job pages", async () => {
    await boot({ state: synced });
    expect(run('webUrl("https://example.com/job?a=1&b=2")')).toBe("https://example.com/job?a=1&b=2");
  });
});

describe("email links", () => {
  it("keeps the sign-in result in the URL until the client has read it", async () => {
    await boot({ state: synced });
    run('location.hash = "#access_token=abc&type=recovery"; restoreNavFromHash()');
    expect(dom.window.location.hash).toBe("#access_token=abc&type=recovery");
  });
});

describe("summary cards", () => {
  it("counts screening as interview motion", async () => {
    await boot({ state: synced });
    run('applications = ["Applied", "Screening", "Interview", "Final"].map((status, i) => normalizeApplication({ id: String(i), status })); renderStats()');
    expect(run("els.interviewCount.textContent")).toBe("3");
  });
});

describe("status changes", () => {
  it("records history and fills the stage date", async () => {
    await boot({ state: synced });
    const next = run<App>(
      `withStatus(normalizeApplication({ id: "a", status: "Applied", appliedDate: "2026-01-01" }), "Interview", "2026-01-09")`,
    );
    expect(next.interviewDate).toBe("2026-01-09");
    expect([...next.statusHistory!].map((entry) => entry.status)).toEqual(["Applied", "Interview"]);
  });
});
