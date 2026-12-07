/**
 * Every application address on the site, in one small file.
 *
 * It is deliberately separate from src/lib/execApplications.ts. That module
 * carries all twelve roles and their questions, and the navigation, the
 * Collective section and the Join section need nothing from it but a path —
 * importing it there would ship the whole schema to every visitor of the home
 * page. Nothing here imports anything, so it costs a few bytes wherever it
 * lands.
 *
 * ⛔ In the App Router a folder's name IS the URL, so each constant must match
 * its folder:
 *   APPLY_PATH             → src/app/apply/             (retired, forwards to /links)
 *   MEMBER_APPLY_PATH      → src/app/apply/member/      (the member sign up)
 *   EXEC_APPLICATIONS_PATH → src/app/apply/executives/  (closed: redirects to /apply)
 *   EXEC_APPLICATIONS_API  → src/app/api/exec-applications/
 *   REP_APPLICATIONS_PATH  → src/app/apply/first-year-rep/ (the First Year Rep application)
 *   REP_APPLICATIONS_API   → src/app/api/rep-applications/
 *   REP_INTERVIEW_PATH     → src/app/apply/first-year-rep/interview/ (shortlisted reps book an interview)
 *   REP_BOOKING_API        → src/app/api/rep-booking/
 *   CONTENT_APPLICATIONS_PATH → src/app/apply/content-team/ (Content team applications)
 *   CONTENT_APPLICATIONS_API  → src/app/api/content-applications/
 *
 * ⛔ MEMBER_APPLY_PATH and /api/join belong to the member sign up. The exec
 * flow never reads, posts to or changes either of them.
 *
 * Since 7 Dec 2026 every "Join WEC" call to action points at LINKS_PATH, the
 * one page with joining, open roles, the next event and socials. APPLY_PATH
 * (the old chooser) is retired and forwards to LINKS_PATH, so printed and
 * shared /apply links keep working.
 */
export const APPLY_PATH = "/apply";
// joinwec.ca/links: every "Join WEC" button lands here (his order, 7 Dec 2026),
// and /apply now forwards here too.
export const LINKS_PATH = "/links";
export const MEMBER_APPLY_PATH = "/apply/member";
export const EXEC_APPLICATIONS_PATH = "/apply/executives";
export const EXEC_APPLICATIONS_API = "/api/exec-applications";
export const REP_APPLICATIONS_PATH = "/apply/first-year-rep";
export const REP_APPLICATIONS_API = "/api/rep-applications";
export const REP_INTERVIEW_PATH = "/apply/first-year-rep/interview";
export const REP_BOOKING_API = "/api/rep-booking";
export const CONTENT_APPLICATIONS_PATH = "/apply/content-team";
export const CONTENT_APPLICATIONS_API = "/api/content-applications";
