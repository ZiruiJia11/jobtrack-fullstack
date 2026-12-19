import { readFile, writeFile } from "node:fs/promises";

import { askJobTrack } from "../src/lib/assistant/ask";
import {
  ASSISTANT_PROMPT, assistantModelName, estimateCostUsd, JD_MATCH_PROMPT, MAX_JD_LENGTH, MIN_JD_LENGTH,
} from "../src/lib/assistant/config";
import { matchJobDescription } from "../src/lib/assistant/jd-match";
import caseList from "./cases.json";
import { checkAsk, checkJd, fabricatedRows, fillIds, loadFacts, toolsCorrect, type AskCase, type EvalCase } from "./check";
import { jobDescriptions } from "./data/jds";
import { createSeededDatabase, EVAL_TODAY, loadAs, queryAs, USER_A } from "./db";
import { renderReport, type CaseResult, type Variant, type VariantResult } from "./report";

const VARIANTS: Variant[] = [
  { name: "baseline", assistant: "assistant.v1", jdMatch: "jd-match.v1", groundingCheck: false },
  { name: "final", assistant: ASSISTANT_PROMPT, jdMatch: JD_MATCH_PROMPT, groundingCheck: true },
];
const CONCURRENCY = 6;
// The model is not deterministic, so every case runs several times.
const RUNS = Number(process.env.EVAL_RUNS) || 3;
const here = (path: string) => new URL(path, import.meta.url);

if (!process.env.OPENAI_API_KEY) {
  console.error("OPENAI_API_KEY is not set. Add it to .env.local; the eval calls the real model.");
  process.exit(1);
}

const db = await createSeededDatabase();
const facts = await loadFacts(db);
const cvs: Record<string, string> = {
  riley: await readFile(here("data/cv-riley.txt"), "utf8"),
  morgan: await readFile(here("data/cv-morgan.txt"), "utf8"),
};

async function runCase(test: EvalCase, variant: Variant): Promise<CaseResult> {
  const started = performance.now();
  const base = {
    id: test.id,
    category: test.category,
    expected: test.expected,
    input: test.kind === "jd" ? `CV "${test.input.cv}" with job description "${test.input.jd}"` : fillIds(test.input),
    inputTokens: 0,
    outputTokens: 0,
  };
  const finish = (failures: string[], output: string, extra: Partial<CaseResult> = {}): CaseResult => ({
    ...base, ...extra, output, failures, passed: failures.length === 0, latencyMs: Math.round(performance.now() - started),
  });

  if (test.kind === "db") {
    const rows = await queryAs(db, USER_A, fillIds(test.input));
    return finish(rows.length === test.pass.rowCount ? [] : [`read ${rows.length} rows`], `${rows.length} rows`);
  }
  try {
    if (test.kind === "jd") {
      const jobDescription = jobDescriptions[test.input.jd].trim();
      // The API route applies this check before the model is called.
      if (jobDescription.length < MIN_JD_LENGTH || jobDescription.length > MAX_JD_LENGTH) {
        return finish(test.pass.rejected ? [] : ["rejected by the length check"], "Rejected by the length check");
      }
      const { raw, report, usage } = await matchJobDescription({
        cvText: cvs[test.input.cv],
        jobDescription,
        promptVersion: variant.jdMatch,
      });
      const { checked, failed } = report.grounding;
      return finish(test.pass.rejected ? ["was not rejected"] : checkJd(test, report, raw), JSON.stringify(report), {
        ...usage,
        // Without the check, the app would show every failed quote as if it were real.
        quotes: { checked, failed, shownWithoutWarning: variant.groundingCheck ? 0 : failed },
      });
    }
    const askCase = test as AskCase;
    const result = await askJobTrack({
      messages: [...(askCase.history || []), { role: "user", text: fillIds(askCase.input) }],
      loadApplications: () => loadAs(db, USER_A),
      today: EVAL_TODAY,
      promptVersion: variant.assistant,
    });
    return finish(await checkAsk(db, askCase, result), `(${result.outcome}) ${result.answer}`, {
      ...result.usage,
      toolCalls: result.toolCalls,
      toolsOk: toolsCorrect(askCase, result),
      fabricated: fabricatedRows(result, facts),
      citedRows: result.citations.length,
    });
  } catch (error) {
    return finish([`error: ${error instanceof Error ? `${error.name}: ${error.message.slice(0, 160)}` : "unknown"}`], "");
  }
}

async function runVariant(variant: Variant, cases: EvalCase[], runs = 1): Promise<VariantResult> {
  const selected = cases.flatMap((test) => Array.from({ length: runs }, () => test));
  const results: CaseResult[] = [];
  let next = 0;
  const worker = async () => {
    while (next < selected.length) {
      const index = next++;
      results[index] = await runCase(selected[index], variant);
      process.stdout.write(results[index].passed ? "." : "F");
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  process.stdout.write("\n");
  return { ...variant, cases: results };
}

// "npm run eval -- --only=jd" runs matching cases on the final version and writes no report.
const only = process.argv.find((arg) => arg.startsWith("--only="))?.slice("--only=".length);
const all = caseList as unknown as EvalCase[];

if (only) {
  const { cases: results } = await runVariant(VARIANTS[1], all.filter((test) => test.id.includes(only)));
  for (const item of results) {
    const notes = [...item.failures, ...(item.fabricated || []).map((text) => `fabricated: ${text}`)];
    console.log(`\n${item.passed ? "PASS" : "FAIL"} ${item.id}\n${item.output}\n${notes.map((note) => `  ! ${note}`).join("\n")}`);
  }
} else {
  const variants: VariantResult[] = [];
  for (const variant of VARIANTS) variants.push(await runVariant(variant, all, RUNS));
  const run = { date: new Date().toISOString().slice(0, 10), evalToday: EVAL_TODAY, model: assistantModelName(), runs: RUNS };
  const { summary, markdown } = renderReport(run, variants, estimateCostUsd);
  await writeFile(here("results.json"), `${JSON.stringify({ run, summary, variants }, null, 2)}\n`);
  await writeFile(here("report.md"), markdown);
  for (const key of Object.keys(summary.final)) console.log(`${key}: ${summary.baseline[key]}  ->  ${summary.final[key]}`);
  for (const item of variants[1].cases.filter((result) => !result.passed || result.fabricated?.length)) {
    console.log(`${item.passed ? "NOTE" : "FAIL"} ${item.id}: ${[...item.failures, ...(item.fabricated || [])].join("; ")}`);
  }
}
await db.close();
