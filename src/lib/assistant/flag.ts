/** Kept apart from config.ts so the page does not load the AI SDK. */
export function isAssistantEnabled() {
  return process.env.AI_ASSISTANT_ENABLED === "true";
}
