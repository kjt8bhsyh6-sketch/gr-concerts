// ===== SITE SETTINGS — safe to edit =====
// Leave a value as "" to keep that feature hidden on the site.
const CONFIG = {
  SITE_URL: "https://grhappenings.com/",
  NEW_DAYS: 7,              // how many days a show counts as NEW
  JUST_ANNOUNCED_MAX: 8,    // how many items in the Just Announced box
  // Old external-form slot (unused; the dedicated /submit page replaced it). Keep "".
  SUBMIT_FORM_URL: "",
  // Submit an event (submit.html, Option A). Bill shipped it 2026-12-13.
  SHOW_SUBMIT_EVENT: true,
  // Production Worker grh-profiles on the site's own /api route (same origin).
  SUBMIT_API_URL: "https://grhappenings.com/api/submit-event",
  // Public Turnstile sitekey for grhappenings.com + www (the secret lives only in the Worker).
  TURNSTILE_SITEKEY: "0x4AAAAAAGttQmsapxX2wnja",
  // Comments (giscus): fill all four from https://giscus.app to show comments.
  GISCUS: { repo: "", repoId: "", category: "", categoryId: "" },
};
