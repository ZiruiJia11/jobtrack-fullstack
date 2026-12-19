import { generateText, isStepCount, Output, type LanguageModel } from "ai";
import { z } from "zod";

import type { AssistantApplication, LoadApplications } from "./applications";
import { ASSISTANT_PROMPT, modelSettings } from "./config";
import { datesIn } from "./grounding";
import { loadPrompt } from "./prompts";
import { redactPii } from "./redact";
import { createAssistantTools } from "./tools";

const MAX_STEPS = 6;

const answerSchema = z.object({
  outcome: z.enum(["answered", "no_match", "needs_clarification", "out_of_scope", "refused"]),
  answer: z.string().describe("Plain text for the user. Cite rows as [A1], using refs returned by the tools"),
});

export type AskOutcome = z.infer<typeof answerSchema>["outcome"];
export type ChatMessage = { role: "user" | "assistant"; text: string };

export type Citation = {
  number: number;
  id: string;
  company: string;
  role: string;
  status: string;
  appliedDate: string;
};

export type AskResult = {
  outcome: AskOutcome;
  answer: string;
  citations: Citation[];
  /** Problems found by the checks in verifyAnswer. Empty means none were found. */
  warnings: string[];
  /** Refs in the model's text that no tool returned. Removed from the answer. */
  unknownRefs: string[];
  unsupportedDates: string[];
  checks: number;
  toolCalls: string[];
  usage: { inputTokens: number; outputTokens: number };
  /** The model's text before markers were renumbered. Used by the eval only. */
  rawAnswer: string;
};

const MARKER = /\[\s*(A\d+(?:\s*,\s*A\d+)*)\s*\]/g;

/**
 * Checks the answer against the tool results. Citation details come from the
 * database row, never from the model, so a citation cannot show invented data.
 */
export function verifyAnswer(args: {
  answer: string;
  outcome: AskOutcome;
  byRef: Map<string, AssistantApplication>;
  toolCalls: string[];
  /** Everything the model was given: tool results, the question and today's date. */
  evidence: string;
}) {
  const { outcome, byRef, toolCalls, evidence } = args;
  const numbers = new Map<string, number>();
  const unknownRefs: string[] = [];
  let checks = 0;

  const answer = args.answer
    .replace(MARKER, (_marker, list: string) =>
      list
        .split(/\s*,\s*/)
        .map((ref) => {
          checks += 1;
          if (!byRef.has(ref)) {
            unknownRefs.push(ref);
            return "";
          }
          if (!numbers.has(ref)) numbers.set(ref, numbers.size + 1);
          return `[${numbers.get(ref)}]`;
        })
        .join(""),
    )
    .replace(/[ \t]+([.,;:])/g, "$1")
    .trim();

  const known = new Set(datesIn(evidence));
  const dates = datesIn(args.answer);
  checks += dates.length;
  const unsupportedDates = dates.filter((date) => !known.has(date));

  const warnings: string[] = [];
  if (unknownRefs.length) warnings.push("A citation did not match any of your applications and was removed.");
  if (unsupportedDates.length) warnings.push(`Not found in your records: ${unsupportedDates.join(", ")}.`);
  if (outcome === "answered" && toolCalls.length === 0) warnings.push("This answer was not checked against your records.");
  else if (outcome === "answered" && numbers.size === 0 && !toolCalls.includes("get_stats")) {
    warnings.push("This answer does not cite any application.");
  }

  const citations = [...numbers].map(([ref, number]) => {
    const app = byRef.get(ref)!;
    return { number, id: app.id, company: app.company, role: app.role, status: app.status, appliedDate: app.appliedDate };
  });
  return { answer, citations, warnings, unknownRefs, unsupportedDates, checks };
}

export async function askJobTrack(args: {
  messages: ChatMessage[];
  loadApplications: LoadApplications;
  today: string;
  model?: LanguageModel;
  promptVersion?: string;
  abortSignal?: AbortSignal;
}): Promise<AskResult> {
  const { loadApplications, today, model, abortSignal } = args;
  const messages = args.messages.map((message) => ({
    role: message.role,
    // Old citation numbers mean nothing in a new request.
    content: redactPii(message.role === "assistant" ? message.text.replace(/\[\d+\]/g, "") : message.text),
  }));
  const weekday = new Intl.DateTimeFormat("en-NZ", { weekday: "long", timeZone: "UTC" }).format(new Date(`${today}T00:00:00Z`));
  const { tools, byRef } = createAssistantTools(loadApplications, today);

  const result = await generateText({
    ...modelSettings("ask", model),
    instructions: `${await loadPrompt(args.promptVersion ?? ASSISTANT_PROMPT)}\n\nToday is ${weekday} ${today}.`,
    messages,
    tools,
    output: Output.object({ schema: answerSchema }),
    stopWhen: isStepCount(MAX_STEPS),
    // The last step must be the answer, not another tool call.
    prepareStep: ({ stepNumber }) => (stepNumber === MAX_STEPS - 1 ? { toolChoice: "none" as const } : {}),
    abortSignal,
  });

  const toolCalls = result.steps.flatMap((step) => step.toolCalls.map((call) => call.toolName));
  const toolOutputs = result.steps.flatMap((step) => step.toolResults.map((item) => item.output));
  const { outcome, answer: rawAnswer } = result.output;
  const question = messages.map((message) => message.content).join("\n");
  return {
    outcome,
    rawAnswer,
    toolCalls,
    ...verifyAnswer({ answer: rawAnswer, outcome, byRef, toolCalls, evidence: `${today}\n${question}\n${JSON.stringify(toolOutputs)}` }),
    usage: { inputTokens: result.usage.inputTokens || 0, outputTokens: result.usage.outputTokens || 0 },
  };
}
