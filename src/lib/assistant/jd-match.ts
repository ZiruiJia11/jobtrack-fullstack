import { generateText, Output, type LanguageModel } from "ai";
import { z } from "zod";

import { JD_MATCH_PROMPT, modelSettings } from "./config";
import { isVerbatimQuote } from "./grounding";
import { loadPrompt } from "./prompts";
import { redactPii } from "./redact";

export const jdMatchSchema = z.object({
  usable: z.boolean().describe("False when the text is not a job description that can be analysed"),
  unusableReason: z.string().nullable(),
  requirements: z
    .array(
      z.object({
        requirement: z.string().describe("Short English label for one requirement"),
        priority: z.enum(["must_have", "nice_to_have"]),
        jdQuote: z.string().describe("Exact text copied from the job description"),
        match: z.enum(["strong", "partial", "none"]),
        evidence: z.array(z.string()).max(3).describe("Exact text copied from the CV. Empty when match is none"),
      }),
    )
    .max(15),
  doNotClaim: z.array(z.string()).max(15).describe("Skills or facts in the job description that the CV does not support"),
  talkingPoints: z
    .array(z.object({ point: z.string(), evidence: z.string().describe("Exact text copied from the CV") }))
    .max(5),
});

export type JdMatchOutput = z.infer<typeof jdMatchSchema>;
type CheckedQuote = { quote: string; verified: boolean };

export type JdMatchReport = {
  usable: boolean;
  unusableReason: string | null;
  requirements: Array<{
    requirement: string;
    priority: "must_have" | "nice_to_have";
    jdQuote: CheckedQuote;
    /** "unverified" replaces strong or partial when no CV quote passed the check. */
    match: "strong" | "partial" | "none" | "unverified";
    evidence: CheckedQuote[];
  }>;
  gaps: string[];
  doNotClaim: string[];
  talkingPoints: Array<{ point: string; evidence: CheckedQuote }>;
  grounding: { checked: number; failed: number };
};

/** Compares every quote with the source texts. Nothing the model says about itself is trusted. */
export function verifyJdMatch(output: JdMatchOutput, cvText: string, jobDescription: string): JdMatchReport {
  let checked = 0;
  let failed = 0;
  const check = (quote: string, source: string): CheckedQuote => {
    const verified = isVerbatimQuote(quote, source);
    checked += 1;
    if (!verified) failed += 1;
    return { quote, verified };
  };

  const requirements = output.requirements.map((item) => {
    const evidence = item.match === "none" ? [] : item.evidence.map((quote) => check(quote, cvText));
    const supported = item.match === "none" || evidence.some((quote) => quote.verified);
    return {
      requirement: item.requirement,
      priority: item.priority,
      jdQuote: check(item.jdQuote, jobDescription),
      match: supported ? item.match : ("unverified" as const),
      evidence,
    };
  });

  return {
    usable: output.usable,
    unusableReason: output.usable ? null : output.unusableReason || "This does not look like a job description.",
    requirements,
    gaps: requirements.filter((item) => item.match === "none").map((item) => item.requirement),
    doNotClaim: output.doNotClaim,
    talkingPoints: output.talkingPoints.map(({ point, evidence }) => ({ point, evidence: check(evidence, cvText) })),
    grounding: { checked, failed },
  };
}

/** Stops pasted text from closing the tag that marks it as data. */
const fenced = (tag: string, text: string) => `<${tag}>\n${text.replace(/<\/?(?:cv|job_description)>/gi, "")}\n</${tag}>`;

export async function matchJobDescription(args: {
  cvText: string;
  jobDescription: string;
  model?: LanguageModel;
  promptVersion?: string;
  abortSignal?: AbortSignal;
}) {
  const result = await generateText({
    ...modelSettings("jd_match", args.model),
    instructions: await loadPrompt(args.promptVersion ?? JD_MATCH_PROMPT),
    prompt: `${fenced("cv", redactPii(args.cvText))}\n\n${fenced("job_description", redactPii(args.jobDescription))}`,
    output: Output.object({ schema: jdMatchSchema }),
    abortSignal: args.abortSignal,
  });
  return {
    raw: result.output,
    report: verifyJdMatch(result.output, args.cvText, args.jobDescription),
    usage: { inputTokens: result.usage.inputTokens || 0, outputTokens: result.usage.outputTokens || 0 },
  };
}
