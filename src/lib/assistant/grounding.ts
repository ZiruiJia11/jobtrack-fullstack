const normalize = (value: string) => value.replace(/\s+/g, " ").trim();
const isLatinWord = (char: string | undefined) => Boolean(char && /[A-Za-z0-9]/.test(char));

/**
 * True when the quote is an exact substring of the source after whitespace is
 * normalised. It may not start or end inside a word, so "Java" is not evidence
 * when the CV only says "JavaScript".
 */
export function isVerbatimQuote(quote: string, source: string) {
  const needle = normalize(quote);
  const haystack = normalize(source);
  if (needle.length < 2) return false;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
    const end = at + needle.length;
    const cutsStart = isLatinWord(needle[0]) && isLatinWord(haystack[at - 1]);
    const cutsEnd = isLatinWord(needle.at(-1)) && isLatinWord(haystack[end]);
    if (!cutsStart && !cutsEnd) return true;
  }
  return false;
}

const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];
const MONTH = `(${MONTHS.map((name) => `${name.slice(0, 3)}(?:${name.slice(3)})?`).join("|")}|sept)`;
const DAY_FIRST = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? ${MONTH},? (\\d{4})\\b`, "gi");
const MONTH_FIRST = new RegExp(`\\b${MONTH} (\\d{1,2})(?:st|nd|rd|th)?,? (\\d{4})\\b`, "gi");

/** Full dates in a text, as YYYY-MM-DD. Reads 2026-06-15, 15 June 2026 and June 15, 2026. */
export function datesIn(text: string) {
  const dates = new Set(text.match(/\b\d{4}-\d{2}-\d{2}\b/g) || []);
  const add = (day: string, name: string, year: string) => {
    const month = MONTHS.findIndex((item) => item.startsWith(name.toLowerCase().slice(0, 3))) + 1;
    dates.add(`${year}-${String(month).padStart(2, "0")}-${day.padStart(2, "0")}`);
  };
  for (const [, day, name, year] of text.matchAll(DAY_FIRST)) add(day, name, year);
  for (const [, name, day, year] of text.matchAll(MONTH_FIRST)) add(day, name, year);
  return [...dates];
}
