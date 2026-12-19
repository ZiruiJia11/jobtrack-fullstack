const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu;
// International numbers (+64 ...), or local ones starting with 0 or a bracketed
// area code. The lookbehind stops a match starting inside a date such as 2026-06-15.
const PHONE =
  /(?<![\p{L}\p{N}]|\d[-/.])(?:\+\d{1,3}[\s.-]?(?:\(0?\d{1,4}\)[\s.-]?)?|\(0?\d{1,4}\)[\s.-]?|0\d{1,3}[\s.-]?)\d{1,4}(?:[\s.-]?\d{2,4}){1,3}(?![\p{L}\p{N}])/gu;
const MIN_PHONE_DIGITS = 8;

/** Removes email addresses and phone numbers. Names and postal addresses are not detected. */
export function redactPii(text: string) {
  return text
    .replace(EMAIL, "[email removed]")
    .replace(PHONE, (match) => (match.replace(/\D/g, "").length >= MIN_PHONE_DIGITS ? "[phone removed]" : match));
}
