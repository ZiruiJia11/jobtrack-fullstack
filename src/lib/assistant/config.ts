import { openai } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";

/** Prompt files used in production. Earlier versions stay in /prompts for comparison. */
export const ASSISTANT_PROMPT = "assistant.v3";
export const JD_MATCH_PROMPT = "jd-match.v2";

export const MAX_QUESTION_LENGTH = 1_000;
export const MAX_HISTORY_MESSAGES = 6;
export const MIN_JD_LENGTH = 80;
export const MAX_JD_LENGTH = 20_000;

export type AssistantKind = "ask" | "jd_match";

function numberFromEnv(name: string, fallback: number) {
  const raw = process.env[name];
  const value = raw ? Number(raw) : NaN;
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export function dailyLimits(kind: AssistantKind) {
  return kind === "ask"
    ? { user: numberFromEnv("AI_ASSISTANT_ASK_USER_LIMIT", 30), site: numberFromEnv("AI_ASSISTANT_ASK_SITE_LIMIT", 150) }
    : { user: numberFromEnv("AI_ASSISTANT_JD_USER_LIMIT", 5), site: numberFromEnv("AI_ASSISTANT_JD_SITE_LIMIT", 25) };
}

export function assistantModelName() {
  return process.env.AI_ASSISTANT_MODEL || process.env.OPENAI_MODEL || "gpt-5.6-luna";
}

/** Model settings shared by both features. Pass a model to replace OpenAI in tests. */
export function modelSettings(kind: AssistantKind, model?: LanguageModel) {
  const temperature = process.env.AI_ASSISTANT_TEMPERATURE;
  return {
    model: model ?? openai(assistantModelName()),
    maxRetries: 0,
    maxOutputTokens:
      kind === "ask"
        ? numberFromEnv("AI_ASSISTANT_MAX_OUTPUT_TOKENS", 2_000)
        : numberFromEnv("AI_JD_MATCH_MAX_OUTPUT_TOKENS", 6_000),
    ...(temperature ? { temperature: Number(temperature) } : {}),
    providerOptions: {
      // store: false asks OpenAI not to keep the response for later retrieval.
      openai: { store: false, reasoningEffort: process.env.AI_ASSISTANT_REASONING_EFFORT || "low" },
    },
  };
}

export function estimateCostUsd(inputTokens: number, outputTokens: number) {
  return (
    (inputTokens * numberFromEnv("AI_PRICE_INPUT_PER_M", 0.2) +
      outputTokens * numberFromEnv("AI_PRICE_OUTPUT_PER_M", 1.2)) /
    1_000_000
  );
}

/** Today's calendar date in New Zealand, where the app's daily limits also reset. */
export function todayInNewZealand(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Auckland" }).format(now);
}
