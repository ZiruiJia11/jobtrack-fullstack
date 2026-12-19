import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const mocks = vi.hoisted(() => ({
  user: null as null | { id: string; email: string },
  isAdmin: false,
  existing: [] as Array<{ id: string; user_id: string }>,
  writes: [] as Array<{ client: string; rows: Array<Record<string, unknown>> }>,
  signed: [] as string[],
  uploads: [] as string[],
  filters: [] as unknown[][],
  consume: vi.fn(),
  generate: vi.fn(),
  readProfile: vi.fn(),
}));

vi.mock("@/lib/supabase-server", () => {
  const client = (name: string) => ({
    from: () => ({
      select: () => ({
        in: async () => ({ data: mocks.existing, error: null }),
        eq: (...filter: unknown[]) => {
          mocks.filters.push(filter);
          return { order: async () => ({ data: [], error: null }) };
        },
      }),
      upsert: async (rows: Row[]) => {
        mocks.writes.push({ client: name, rows });
        return { error: null };
      },
    }),
    storage: {
      getBucket: async () => ({ data: {} }),
      from: () => ({
        createSignedUrl: async (path: string) => {
          mocks.signed.push(path);
          return { data: { signedUrl: "https://signed.example" }, error: null };
        },
        upload: async (path: string) => {
          mocks.uploads.push(path);
          return { error: null };
        },
      }),
    },
  });
  return {
    getUserFromRequest: async () => ({
      user: mocks.user,
      isAdmin: mocks.isAdmin,
      error: mocks.user ? null : "Missing auth token",
    }),
    getSupabaseAdmin: () => client("service-role"),
    getSupabaseForRequest: () => client("caller"),
  };
});
vi.mock("@/lib/ai-usage", () => ({ consumeAiAttempt: mocks.consume, readAiUsage: vi.fn() }));
vi.mock("@/lib/candidate-profile-store", () => ({ readCandidateProfile: mocks.readProfile }));
vi.mock("@/lib/agent/job-match-agent", () => ({ createJobMatchAgent: () => ({ generate: mocks.generate }) }));

import { GET as listUsers } from "@/app/api/admin/users/route";
import { GET as listApplications, POST as saveApplications } from "@/app/api/applications/route";
import { GET as downloadCv, POST as uploadCv } from "@/app/api/cv/route";
import { POST as matchJob } from "@/app/api/job-match/route";
import fixture from "../public/demo-fixture.json";

const me = { id: "11111111-1111-4111-8111-111111111111", email: "me@example.com" };
const other = "22222222-2222-4222-8222-222222222222";
const base = "http://localhost/api";
const post = (path: string, body: unknown) =>
  new Request(`${base}/${path}`, { method: "POST", body: JSON.stringify(body) });

beforeEach(() => {
  Object.assign(mocks, { user: me, isAdmin: false, existing: [], writes: [], signed: [], uploads: [], filters: [] });
  mocks.consume.mockReset();
  mocks.generate.mockReset();
  mocks.readProfile.mockReset().mockResolvedValue({ text: "CV text", fileName: "cv.txt", updatedAt: "" });
});

describe("authorization", () => {
  it("rejects anonymous callers on every route", async () => {
    mocks.user = null;
    const responses = await Promise.all([
      listApplications(new Request(`${base}/applications`)),
      saveApplications(post("applications", {})),
      listUsers(new Request(`${base}/admin/users`)),
      downloadCv(new Request(`${base}/cv`)),
      matchJob(post("job-match", {})),
    ]);
    expect(responses.map((response) => response.status)).toEqual([401, 401, 401, 401, 401]);
  });

  it("stops ordinary users reaching admin or other users' data", async () => {
    expect((await listUsers(new Request(`${base}/admin/users`))).status).toBe(403);
    expect((await listApplications(new Request(`${base}/applications?userId=${other}`))).status).toBe(403);
    const save = await saveApplications(post("applications", { userId: other, applications: [{ id: "a" }] }));
    expect(save.status).toBe(403);
    expect(mocks.writes).toEqual([]);
  });

  it("filters ordinary reads by the signed-in user", async () => {
    await listApplications(new Request(`${base}/applications`));
    expect(mocks.filters).toEqual([["user_id", me.id]]);
  });
});

describe("saving applications", () => {
  it("writes ordinary saves under RLS and ignores an owner in the record", async () => {
    await saveApplications(post("applications", { applications: [{ id: "a", user_id: other }] }));
    expect(mocks.writes[0].client).toBe("caller");
    expect(mocks.writes[0].rows[0].user_id).toBe(me.id);
  });

  it("does not let an admin save move a record between users", async () => {
    mocks.isAdmin = true;
    mocks.existing = [{ id: "a", user_id: other }];
    expect((await saveApplications(post("applications", { applications: [{ id: "a" }] }))).status).toBe(409);
    expect(mocks.writes).toEqual([]);
  });
});

describe("CV files", () => {
  const download = (path: string) => downloadCv(new Request(`${base}/cv?path=${encodeURIComponent(path)}`));

  it("signs the caller's own file", async () => {
    expect((await download(`${me.id}/app/1-cv.pdf`)).status).toBe(200);
  });

  it("never signs a path that traverses to another user's CV", async () => {
    expect((await download(`${me.id}/../../candidate-profiles/${other}/profile.json`)).status).toBe(404);
    expect((await download(`${me.id}/%2e%2e/${other}/app/cv.pdf`)).status).toBe(404);
    expect(mocks.signed).toEqual([]);
  });

  it("rejects a traversing application id on upload", async () => {
    const form = new FormData();
    form.set("appId", `../${other}`);
    form.set("file", new File(["cv"], "cv.txt"));
    const response = await uploadCv(new Request(`${base}/cv`, { method: "POST", body: form }));
    expect(response.status).toBe(400);
    expect(mocks.uploads).toEqual([]);
  });
});

describe("AI match", () => {
  const job = { company: "Orbit", role: "Engineer", jobDescription: "Build APIs. ".repeat(10) };

  beforeEach(() => {
    vi.stubEnv("OPENAI_API_KEY", "test");
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("does not call the model once the allowance is used", async () => {
    const resets_at = new Date(Date.now() + 60_000).toISOString();
    mocks.consume.mockResolvedValue({ allowed: false, reason: "user_limit", resets_at });
    const response = await matchJob(post("job-match", job));
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("fails closed when usage cannot be recorded", async () => {
    mocks.consume.mockRejectedValue(new Error("database down"));
    expect((await matchJob(post("job-match", job))).status).toBe(502);
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("does not spend an attempt when there is no CV", async () => {
    mocks.readProfile.mockResolvedValue(null);
    expect((await matchJob(post("job-match", job))).status).toBe(409);
    expect(mocks.consume).not.toHaveBeenCalled();
  });

  it("keeps internal errors out of the response", async () => {
    mocks.consume.mockResolvedValue({ allowed: true, used: 1, daily_limit: 2 });
    mocks.generate.mockRejectedValue(new Error("secret detail"));
    const response = await matchJob(post("job-match", job));
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain("secret detail");
  });

  it("serves the fixed sample only to the demo account, without spending allowance", async () => {
    const sample = { ...fixture.jobs[0], mode: "sample" };
    expect((await matchJob(post("job-match", sample))).status).toBe(403);
    mocks.user = { id: me.id, email: fixture.email };
    expect(await (await matchJob(post("job-match", sample))).json()).toMatchObject({ sample: true, trace: [] });
    expect(mocks.consume).not.toHaveBeenCalled();
  });
});
