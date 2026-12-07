/**
 * Content team hiring review in WEC OS (/os/content-hiring). The database side is
 * supabase/migrations/20261207000200_content_review.sql.
 */

export const CONTENT_HIRING_PATH = "/os/content-hiring";
export const CONTENT_HIRING_PERMISSION = "content_hiring.review";
export const CONTENT_NOTES_MAX = 2000;

// In pipeline order. The database allows exactly these keys.
export const CONTENT_STATUSES = {
  new: "New",
  reviewing: "Reviewing",
  interview_booked: "Interview booked",
  interviewed: "Interviewed",
  offer_sent: "Offer sent",
  accepted: "Accepted",
  declined: "Declined",
  not_selected: "Not selected",
} as const;
export type ContentStatus = keyof typeof CONTENT_STATUSES;

// The colour of each status pill, from the tones os.css already has.
export const STATUS_TONE: Record<ContentStatus, string> = {
  new: "plain", reviewing: "info", interview_booked: "info", interviewed: "info",
  offer_sent: "warn", accepted: "good", declined: "bad", not_selected: "bad",
};

export type ContentListRow = {
  id: string; name: string; program: string; year: string; submitted_at: string;
  status: ContentStatus; rating: number | null; interview_at: string | null; other_clubs: string;
};
export type ContentList = { open: boolean; rows: ContentListRow[] };

export type ContentApplicationFull = {
  id: string; name: string; western_email: string; program: string; year: string;
  about: string; experience: string; tools: string; low_signups: string; other_clubs: string;
  submitted_at: string; status: ContentStatus; rating: number | null; notes: string;
  interview_at: string | null; reviewed_at: string | null; reviewed_by: string | null;
};
export type ContentReview = { application: ContentApplicationFull; prev_id: string | null; next_id: string | null };

export const torontoDateTime = (v: string) =>
  new Date(v).toLocaleString("en-CA", { timeZone: "America/Toronto", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
export const torontoDate = (v: string) =>
  new Date(v).toLocaleDateString("en-CA", { timeZone: "America/Toronto", month: "short", day: "numeric" });
