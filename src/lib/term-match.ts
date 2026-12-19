const patterns = new Map<string, RegExp>();

/**
 * Finds a lower-case term in lower-case text without matching inside another word.
 *
 * Short terms must match a whole word (plus a plural "s"), so "java" does not
 * match "javascript" and "ai" does not match "email". Longer terms may continue,
 * so "postgres" still matches "postgresql" and "engineering intern" matches
 * "engineering internship".
 */
export function includesTerm(text: string, term: string) {
  let pattern = patterns.get(term);
  if (!pattern) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const start = /^[a-z0-9]/.test(term) ? "(?<![a-z0-9])" : "";
    const end = term.length <= 5 ? "s?(?![a-z0-9+#])" : "";
    pattern = new RegExp(start + escaped + end);
    if (patterns.size > 1_000) patterns.clear();
    patterns.set(term, pattern);
  }
  return pattern.test(text);
}
