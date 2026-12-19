import { readFile } from "node:fs/promises";
import path from "node:path";

const cache = new Map<string, string>();

/** Reads prompts/<version>.md. Versions are fixed in code, never taken from a request. */
export async function loadPrompt(version: string) {
  let prompt = cache.get(version);
  if (!prompt) {
    prompt = (await readFile(path.join(process.cwd(), "prompts", `${version}.md`), "utf8")).trim();
    cache.set(version, prompt);
  }
  return prompt;
}
