import { tool } from "ai";
import { z } from "zod";

import type { AssistantApplication, LoadApplications } from "./applications";
import { redactPii } from "./redact";

const MAX_ROWS = 25;
const MAX_NOTES = 1_500;
const MAX_JOB_DESCRIPTION = 4_000;
// Same rules as needsAttention and isStaleApplication in public/app.js.
const CLOSED_STATUSES = ["Offer", "Rejected", "Withdrawn"];
const QUIET_DAYS = 30;

const STATUSES = [
  "Saved", "Applied", "Screening", "Interview", "Take-home", "Final", "Offer", "Rejected", "Withdrawn", "No Response",
] as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

const words = (value: string) => value.toLowerCase().split(/[^\p{L}\p{N}+#.]+/u).filter(Boolean);

const COMPANY_SUFFIXES = new Set(["ltd", "limited", "inc", "llc", "pty", "co", "nz"]);
const companyKey = (value: string) => words(value).filter((word) => !COMPANY_SUFFIXES.has(word)).join(" ");

function companyMatches(company: string, wanted: string) {
  const have = companyKey(company);
  const want = companyKey(wanted);
  return Boolean(have && want) && (have.includes(want) || ` ${want} `.includes(` ${have} `));
}

/**
 * The assistant's four read-only tools. They work on rows already limited to
 * the signed-in user, and no tool accepts a user id. Rows are given short
 * references (A1, A2, ...) so the model never handles database ids, and a
 * reference it did not receive can be detected.
 */
export function createAssistantTools(loadApplications: LoadApplications, today: string) {
  const byRef = new Map<string, AssistantApplication>();
  const refById = new Map<string, string>();
  let rows: Promise<AssistantApplication[]> | undefined;
  const load = () => (rows ??= loadApplications());

  function refFor(app: AssistantApplication) {
    let ref = refById.get(app.id);
    if (!ref) {
      ref = `A${refById.size + 1}`;
      refById.set(app.id, ref);
      byRef.set(ref, app);
    }
    return ref;
  }

  const summary = (app: AssistantApplication) => ({
    ref: refFor(app),
    company: app.company,
    role: app.role,
    status: app.status,
    category: app.category,
    source: app.source,
    appliedDate: app.appliedDate || null,
    followUpDate: app.followUpDate || null,
  });

  const tools = {
    search_applications: tool({
      description:
        "Find the user's applications. All filters are optional (use null) and combine with AND. Dates filter the applied date. `total` is the full match count even when the list is cut.",
      inputSchema: z.object({
        query: z.string().max(200).nullable().describe("Keywords that must all appear in the role, company, category, notes or job description"),
        status: z.enum(STATUSES).nullable().describe("Current stage. To find everything sent in a period, use the date filters and leave this null"),
        company: z.string().max(200).nullable().describe("Company name or part of it"),
        source: z.string().max(100).nullable().describe("Where the job was found, such as SEEK, LinkedIn or Referral"),
        date_from: isoDate.nullable().describe("Earliest applied date, YYYY-MM-DD"),
        date_to: isoDate.nullable().describe("Latest applied date, YYYY-MM-DD"),
      }),
      execute: async ({ query, status, company, source, date_from, date_to }) => {
        const terms = words(query || "");
        const matches = (await load())
          .filter((app) => {
            if (status && app.status !== status) return false;
            if (company && !companyMatches(app.company, company)) return false;
            if (source && !app.source.toLowerCase().includes(source.toLowerCase())) return false;
            if (date_from && (!app.appliedDate || app.appliedDate < date_from)) return false;
            if (date_to && (!app.appliedDate || app.appliedDate > date_to)) return false;
            const haystack = [app.company, app.role, app.category, app.notes, app.jobDescription].join(" ").toLowerCase();
            return terms.every((term) => haystack.includes(term));
          })
          .sort((a, b) => b.appliedDate.localeCompare(a.appliedDate) || a.company.localeCompare(b.company));
        return {
          total: matches.length,
          shown: Math.min(matches.length, MAX_ROWS),
          applications: matches.slice(0, MAX_ROWS).map(summary),
        };
      },
    }),

    get_application: tool({
      description: "Read one application in detail: stage dates, status history, notes and job description.",
      inputSchema: z.object({ id: z.string().max(20).describe("A ref returned by another tool, such as A3") }),
      execute: async ({ id }) => {
        const app = byRef.get(id.trim().toUpperCase());
        if (!app) return { found: false as const };
        return {
          found: true as const,
          ...summary(app),
          jobType: app.jobType || null,
          screenDate: app.screenDate || null,
          interviewDate: app.interviewDate || null,
          finalDate: app.finalDate || null,
          decisionDate: app.decisionDate || null,
          statusHistory: app.statusHistory,
          untrusted_notes: redactPii(app.notes).slice(0, MAX_NOTES),
          untrusted_job_description: redactPii(app.jobDescription).slice(0, MAX_JOB_DESCRIPTION),
        };
      },
    }),

    list_followups: tool({
      description:
        "List open applications that need a follow-up: overdue, due today, due within the given number of days, and quiet (applied 30 or more days ago with no later stage). Offer, Rejected and Withdrawn are excluded.",
      inputSchema: z.object({
        within_days: z.number().int().min(0).max(365).describe("How many days ahead to look. Use 7 for this week"),
      }),
      execute: async ({ within_days }) => {
        const open = (await load()).filter((app) => !CLOSED_STATUSES.includes(app.status));
        const dated = open
          .filter((app) => app.followUpDate)
          .map((app) => ({ app, days: daysBetween(today, app.followUpDate) }))
          .sort((a, b) => a.days - b.days);
        const quiet = open
          .filter((app) => app.appliedDate && !app.screenDate && !app.interviewDate && !app.finalDate && !app.decisionDate)
          .map((app) => ({ app, days: daysBetween(app.appliedDate, today) }))
          .filter(({ days }) => days >= QUIET_DAYS)
          .sort((a, b) => b.days - a.days);
        const group = (items: Array<{ app: AssistantApplication; days: number }>, label: string) => ({
          total: items.length,
          applications: items.slice(0, MAX_ROWS).map(({ app, days }) => ({ ...summary(app), [label]: Math.abs(days) })),
        });
        return {
          today,
          overdue: group(dated.filter(({ days }) => days < 0), "daysOverdue"),
          dueToday: group(dated.filter(({ days }) => days === 0), "daysUntilDue"),
          upcoming: group(dated.filter(({ days }) => days > 0 && days <= within_days), "daysUntilDue"),
          quiet: group(quiet, "daysSinceApplied"),
        };
      },
    }),

    get_stats: tool({
      description: "Count all of the user's applications by status, source, category or month applied.",
      inputSchema: z.object({ group_by: z.enum(["status", "source", "category", "month"]) }),
      execute: async ({ group_by }) => {
        const counts = new Map<string, number>();
        const apps = await load();
        for (const app of apps) {
          const key = group_by === "month" ? app.appliedDate.slice(0, 7) || "No applied date" : app[group_by];
          counts.set(key, (counts.get(key) || 0) + 1);
        }
        return {
          total: apps.length,
          groups: [...counts]
            .map(([value, count]) => ({ value, count }))
            .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)),
        };
      },
    }),
  };

  return { tools, byRef };
}
