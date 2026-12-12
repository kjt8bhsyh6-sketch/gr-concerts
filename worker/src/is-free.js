// Free-admission classifier for the public events feed (GET /api/public/events -> `isFree`).
// Conservative on purpose: true ONLY when the listing text itself says admission is free. Everything else is false
// ("not verified free", not "paid"). Never reads links, venues or genres, and never guesses from a venue's usual policy.
// Counts as free:   "(free)", "(free; Wawy\u00e9 Oasis)", "(free, 21+; ...)", "FREE - Improv Jam", "Free Show Friday: ...",
//                   "no cover", "free admission" (whole event).
// Never counts:     "Free Nights & Weekends" (a tour name), "Free Throw" (a band), "free parking", "free gift",
//                   "free with admission", "free for kids", "pay what you can", "buy one get one free", or any text with a $ price.

const NEGATED = /\b(?:not|isn'?t|aren'?t|no longer|never)\s+(?:be\s+)?free\b/i;
const PRICE = /\$\s*\d/;
const MARKERS = [
  /^\s*free\s*[-:\u2013\u2014]/i,                   // "FREE - Improv Jam", "Free: Open Mic"
  /^\s*free show friday\b/i,                         // Speciation Artisan Ales weekly series
  /\(\s*free\s*(?:[;,)]|\s[\u2013\u2014-])/i,       // "(free)", "(free; ...)", "(free, all ages; ...)"
  /\bno cover\b(?!\s+(?:before|until|after)\b)/i,   // "no cover" but not "no cover before 8"
];
// "free admission" counts only for the whole event, not "free admission for kids" / "free admission with ..."
const FREE_ADMISSION = /\bfree admission\b(?!\s+(?:for|with|to|on|if|when|until|before|after|only|and\s+(?:parking|gift)))/ig;
const RESTRICTED_BEFORE = /\b(?:kids?|children|child|youth|under|ages?|seniors?|members?|military|veterans?|students?|toddlers?)\b[^.;|]{0,30}$/i;

export function isFreeText(...parts) {
  const text = parts.filter(p => typeof p === "string" && p).join(" | ");
  if (!text || PRICE.test(text) || NEGATED.test(text)) return false;
  const title = String(parts[0] || "");
  if (MARKERS.some(re => re.test(title) || re.test(text))) return true;
  FREE_ADMISSION.lastIndex = 0;
  let m;
  while ((m = FREE_ADMISSION.exec(text))) if (!RESTRICTED_BEFORE.test(text.slice(Math.max(0, m.index - 40), m.index))) return true;
  return false;
}
