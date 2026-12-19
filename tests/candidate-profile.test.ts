import { describe, expect, it } from "vitest";

import { assessRequirements, retrieveEvidence } from "@/lib/agent/candidate-profile";

const cv = `Web project
Built JavaScript pages and maintained email templates.

Data project
Designed PostgreSQL tables and REST APIs with Node.js.`;

const statusOf = (requirement: string) => assessRequirements(cv, [requirement])[0].status;

describe("candidate evidence", () => {
  it("does not present JavaScript as Java evidence", () => {
    expect(statusOf("Java")).toBe("missing");
    expect(statusOf("JavaScript")).toBe("matched");
  });

  it("does not find AI inside words such as email or maintained", () => {
    expect(statusOf("AI")).toBe("missing");
  });

  it("still matches plurals, dotted names and longer forms", () => {
    expect(statusOf("API")).toBe("matched");
    expect(statusOf("Node")).toBe("matched");
    expect(statusOf("Postgres")).toBe("matched");
  });

  it("returns the original CV excerpt so a claim can be checked", () => {
    const [top] = retrieveEvidence(cv, ["PostgreSQL"]);
    expect(top.area).toBe("Data project");
    expect(cv).toContain(top.evidence);
  });

  it("reports missing with no evidence instead of guessing", () => {
    expect(assessRequirements(cv, ["Kubernetes"])[0]).toEqual({
      requirement: "Kubernetes",
      status: "missing",
      evidence: null,
      evidenceId: null,
    });
  });
});
