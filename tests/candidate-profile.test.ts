import { readFile } from "node:fs/promises";

import { extractText } from "unpdf";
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

  it("finds a phrase that wraps onto the next line", () => {
    const wrapped = "Built pipelines with GitHub\nActions and studied machine\r\n  learning.";
    expect(retrieveEvidence(wrapped, ["devops"])[0].matchedTerms).toContain("github actions");
    expect(retrieveEvidence(wrapped, ["AI"])[0].matchedTerms).toContain("machine learning");
  });

  it("reads a PDF CV and finds phrases that wrap in it", async () => {
    const bytes = await readFile("tests/fixtures/wrapped-cv.pdf");
    const { text } = await extractText(new Uint8Array(bytes), { mergePages: true });
    expect(text.replace(/\s+/g, " ")).toBe(
      "Alex Example, fictional candidate. Built pipelines with GitHub Actions and studied machine learning at a fictional school.",
    );
    expect(retrieveEvidence(text, ["devops"])[0]?.matchedTerms).toContain("github actions");
  });
});
