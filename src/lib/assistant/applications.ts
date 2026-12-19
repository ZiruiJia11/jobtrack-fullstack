import { getSupabaseForRequest } from "../supabase-server";

type Payload = Record<string, unknown>;

/** The columns of public.applications that the assistant may read. */
export type ApplicationRow = {
  id: string;
  company: string;
  role: string;
  category: string;
  status: string;
  applied_date: string | null;
  follow_up_date: string | null;
  payload: Payload | null;
};

export type AssistantApplication = {
  id: string;
  company: string;
  role: string;
  category: string;
  status: string;
  source: string;
  jobType: string;
  appliedDate: string;
  followUpDate: string;
  screenDate: string;
  interviewDate: string;
  finalDate: string;
  decisionDate: string;
  statusHistory: Array<{ status: string; date: string }>;
  notes: string;
  jobDescription: string;
};

export type LoadApplications = () => Promise<AssistantApplication[]>;

export const APPLICATION_COLUMNS = "id,company,role,category,status,applied_date,follow_up_date,payload";
const PAGE_SIZE = 1_000;

function text(payload: Payload, key: string) {
  const value = payload[key];
  return typeof value === "string" ? value : "";
}

export function applicationFromRow(row: ApplicationRow): AssistantApplication {
  const payload = row.payload || {};
  const history = Array.isArray(payload.statusHistory) ? payload.statusHistory : [];
  return {
    id: row.id,
    company: row.company,
    role: row.role,
    category: row.category,
    status: row.status,
    source: text(payload, "source") || "Company Website", // same default as the app
    jobType: text(payload, "jobType"),
    appliedDate: row.applied_date || "",
    followUpDate: row.follow_up_date || "",
    screenDate: text(payload, "screenDate"),
    interviewDate: text(payload, "interviewDate"),
    finalDate: text(payload, "finalDate"),
    decisionDate: text(payload, "decisionDate"),
    statusHistory: history
      .filter((entry) => typeof entry?.status === "string" && typeof entry?.date === "string")
      .map((entry) => ({ status: entry.status, date: entry.date })),
    notes: text(payload, "notes"),
    jobDescription: text(payload, "jobDescription"),
  };
}

/**
 * Reads the signed-in user's rows with their own token, so row-level security
 * applies. The user id comes from the verified session. Read-only.
 */
export async function loadOwnApplications(request: Request, userId: string) {
  const client = getSupabaseForRequest(request);
  const rows: ApplicationRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await client
      .from("applications")
      .select(APPLICATION_COLUMNS)
      .eq("user_id", userId)
      .order("id")
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error("Applications could not be read");
    rows.push(...((data || []) as ApplicationRow[]));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows.filter((row) => row.payload?.isExample !== true).map(applicationFromRow);
}
