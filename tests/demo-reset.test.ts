import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const demoId = "11111111-1111-4111-8111-111111111111";
const otherId = "22222222-2222-4222-8222-222222222222";

// A small in-memory Supabase: enough to see which rows and files survive.
const state = vi.hoisted(() => ({
  users: [] as Array<{ id: string; email: string }>,
  rows: [] as Array<{ id: string; user_id: string; company?: string }>,
  files: new Set<string>(),
  passwordWorks: true,
  passwordUpdates: [] as string[],
  profiles: [] as string[],
}));

vi.mock("@/lib/candidate-profile-store", () => ({
  saveUploadedCandidateProfile: async ({ userId }: { userId: string }) => state.profiles.push(userId),
}));
vi.mock("@/lib/supabase-server", () => ({
  passwordSignsIn: async () => state.passwordWorks,
  getSupabaseAdmin: () => ({
    auth: {
      admin: {
        listUsers: async () => ({ data: { users: state.users }, error: null }),
        createUser: async ({ email }: { email: string }) => {
          const user = { id: "33333333-3333-4333-8333-333333333333", email };
          state.users.push(user);
          return { data: { user }, error: null };
        },
        updateUserById: async (id: string) => {
          state.passwordUpdates.push(id);
          return { error: null };
        },
      },
    },
    from: () => ({
      upsert: async (rows: typeof state.rows) => {
        const ids = new Set(rows.map((row) => row.id));
        state.rows = [...state.rows.filter((row) => !ids.has(row.id)), ...rows];
        return { error: null };
      },
      delete: () => ({
        eq: (_column: string, userId: string) => ({
          not: async (_id: string, _in: string, list: string) => {
            const keep = list.slice(1, -1).split(",");
            const before = state.rows.length;
            state.rows = state.rows.filter((row) => row.user_id !== userId || keep.includes(row.id));
            return { count: before - state.rows.length, error: null };
          },
        }),
      }),
    }),
    storage: {
      getBucket: async () => ({ data: {} }),
      from: () => ({
        upload: async (path: string) => {
          state.files.add(path);
          return { error: null };
        },
        list: async (prefix: string) => {
          const names = [...state.files]
            .filter((path) => path.startsWith(`${prefix}/`))
            .map((path) => path.slice(prefix.length + 1).split("/")[0]);
          return { data: [...new Set(names)].map((name) => ({ name })), error: null };
        },
        remove: async (paths: string[]) => {
          paths.forEach((path) => state.files.delete(path));
          return { error: null };
        },
      }),
    },
  }),
}));

import { GET } from "@/app/api/cron/reset-demo/route";
import { demoApplications } from "@/lib/demo-data";
import fixture from "../public/demo-fixture.json";

const call = (authorization?: string) =>
  GET(new Request("http://localhost/api/cron/reset-demo", { headers: authorization ? { authorization } : {} }));

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "test-secret");
  Object.assign(state, {
    users: [{ id: otherId, email: "someone@example.com" }, { id: demoId, email: fixture.email }],
    rows: [],
    files: new Set<string>(),
    passwordWorks: true,
    passwordUpdates: [],
    profiles: [],
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("demo reset", () => {
  it("runs only with the cron secret", async () => {
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "");
    expect((await call("Bearer ")).status).toBe(503);
    expect(state.rows).toEqual([]);
  });

  it("restores the demo account and leaves other users alone", async () => {
    state.rows = [
      { id: "visitor-row", user_id: demoId },
      { id: fixture.jobs[0].id, user_id: demoId, company: "Vandalised" },
      { id: "private-row", user_id: otherId },
    ];
    state.files = new Set([`${demoId}/visitor-row/upload.pdf`, `${otherId}/app/cv.pdf`]);

    const response = await call("Bearer test-secret");
    expect(await response.json()).toEqual({ applications: 10, removedApplications: 1, removedFiles: 1 });
    expect(state.rows.filter((row) => row.user_id === demoId)).toHaveLength(10);
    expect(state.rows.find((row) => row.id === fixture.jobs[0].id)?.company).toBe(fixture.jobs[0].company);
    expect(state.rows.some((row) => row.id === "private-row")).toBe(true);
    expect([...state.files].sort()).toEqual(
      [`${demoId}/${fixture.jobs[0].id}/Alex-Taylor-Demo-CV.txt`, `${otherId}/app/cv.pdf`].sort(),
    );
    expect(state.profiles).toEqual([demoId]);
    expect(state.passwordUpdates).toEqual([]);
  });

  it("restores a changed password", async () => {
    state.passwordWorks = false;
    await call("Bearer test-secret");
    expect(state.passwordUpdates).toEqual([demoId]);
  });

  it("creates the account when it is missing", async () => {
    state.users = [];
    expect((await call("Bearer test-secret")).status).toBe(200);
    expect(state.users[0].email).toBe(fixture.email);
  });
});

describe("demo dates", () => {
  // 13:30 UTC on 17 December is already 18 December in New Zealand.
  const apps = demoApplications(new Date("2026-12-17T13:30:00Z"), "path");

  it("stay current in New Zealand time", () => {
    expect(apps[0]).toMatchObject({ appliedDate: "2026-12-10", followUpDate: "2026-12-20" });
  });

  it("give each record an ordered history ending at its status", () => {
    for (const app of apps) {
      const dates = app.statusHistory.map((entry) => entry.date);
      expect(dates).toEqual([...dates].sort());
      expect(app.statusHistory.at(-1)?.status).toBe(app.status);
    }
  });
});
