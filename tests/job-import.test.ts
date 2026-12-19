import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const lookup = vi.hoisted(() => vi.fn());
vi.mock("node:dns/promises", () => ({ lookup, default: { lookup } }));

import { classifyJob, extractJobDetails, importJobFromUrl } from "@/lib/job-import";

const fetchMock = vi.fn();
const description = "Build reliable services with a friendly team. ".repeat(6);
const posting = `<script type="application/ld+json">${JSON.stringify({
  "@graph": [
    {
      "@type": "JobPosting",
      title: "Backend Engineer",
      hiringOrganization: { name: "Orbit" },
      description: `<p>${description}</p>`,
    },
  ],
})}</script>`;

beforeEach(() => {
  lookup.mockReset().mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SSRF protection", () => {
  it.each([
    "http://localhost/job",
    "http://127.0.0.1/job",
    "http://169.254.169.254/latest/meta-data",
    "http://10.0.0.5/job",
    "http://172.16.0.1/job",
    "http://192.168.1.1/job",
    "http://2130706433/job",
    "http://service.internal/job",
    "ftp://example.com/job",
    "https://user:pass@example.com/job",
    "https://example.com:8080/job",
  ])("blocks %s before any request", async (url) => {
    await expect(importJobFromUrl(url)).rejects.toMatchObject({ status: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocks a public hostname that resolves to a private address", async () => {
    lookup.mockResolvedValue([{ address: "93.184.216.34" }, { address: "10.0.0.1" }]);
    await expect(importJobFromUrl("https://jobs.example.com/1")).rejects.toMatchObject({ status: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("checks redirect targets again", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }));
    await expect(importJobFromUrl("https://jobs.example.com/1")).rejects.toMatchObject({ status: 400 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("gives up on a redirect loop", async () => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 302, headers: { location: "/again" } }));
    await expect(importJobFromUrl("https://jobs.example.com/1")).rejects.toThrow("too many times");
  });

  it("stops reading a page that exceeds the size limit without declaring it", async () => {
    fetchMock.mockResolvedValue(new Response("x".repeat(2_000_001), { headers: { "content-type": "text/html" } }));
    await expect(importJobFromUrl("https://jobs.example.com/1")).rejects.toMatchObject({ status: 413 });
  });
});

describe("job extraction", () => {
  it("imports structured data", async () => {
    fetchMock.mockResolvedValue(new Response(posting, { headers: { "content-type": "text/html; charset=utf-8" } }));
    await expect(importJobFromUrl("https://jobs.example.com/1")).resolves.toMatchObject({
      title: "Backend Engineer",
      company: "Orbit",
      category: "Backend",
      source: "Company Website",
    });
  });

  it("falls back to page markup when JSON-LD is malformed", () => {
    const html = `<script type="application/ld+json">{oops</script><h1>Data Analyst</h1>
      <div class="company-name">Harbour</div>
      <div class="job-description"><p>${description}</p><script>bad()</script></div>`;
    const job = extractJobDetails(html, "https://nz.linkedin.com/jobs/1");
    expect(job).toMatchObject({ title: "Data Analyst", company: "Harbour", source: "LinkedIn" });
    expect(job.jobDescription).not.toContain("bad()");
  });

  it("does not trust a lookalike hostname as LinkedIn", () => {
    expect(extractJobDetails(posting, "https://notlinkedin.com/1").source).toBe("Company Website");
  });

  it("reports pages with no job details", () => {
    expect(() => extractJobDetails("<html></html>", "https://example.com")).toThrow("No job details");
  });
});

describe("job classification", () => {
  it.each([
    ["Full Stack Developer", "", "Full-stack"],
    ["Engineering Internship", "", "Software Engineer"],
    ["iOS Developer", "", "Mobile"],
    ["Investment Manager", "Grow client portfolios", "Other"],
  ])("%s (%s) is %s", (title, text, category) => {
    expect(classifyJob(title, text)).toBe(category);
  });
});
