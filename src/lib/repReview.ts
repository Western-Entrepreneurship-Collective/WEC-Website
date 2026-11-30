/**
 * Reviewing First Year Rep applications in WEC OS
 * (supabase/migrations/20261111000100_rep_reviews.sql).
 *
 * Four areas, 1 to 5 each, out of 20, plus a one-line note. The order here is
 * the order of hiring.rep_scores.areas.
 */
export const REVIEW_AREAS = ["Gets things done", "Reliability", "Startup curiosity", "Fit for the role"] as const;
export const SHORTLIST_SIZE = 10;
export const NOTE_MAX = 300;
/** From the hiring plan. Text only: the form's open or closed switch is WEC_REP_APPLICATIONS. */
export const ROUND_CLOSES = "Nov 22";

// average, scored_by and shortlisted are null until you have scored that applicant.
export type RepListRow = {
  id: string; name: string; year: string; program: string; submitted_at: string;
  my_total: number | null; average: number | null; scored_by: number | null; shortlisted: boolean | null;
};
/** can_close_round: true only for whoever holds VP Operations (the database decides). */
export type RepList = { shortlist_count: number; can_close_round: boolean; rows: RepListRow[] };

/**
 * The interview tracker (supabase/migrations/20261130000100_rep_interviews.sql).
 * Keys are the database's own values, in the order the page offers them.
 */
export const INTERVIEW_STATUSES = {
  to_invite: "Not invited yet", invited: "Invited", booked: "Booked", interviewed: "Interviewed", no_show: "No show",
} as const;
export const INTERVIEW_DECISIONS = {
  pending: "Pending", pick: "Picked", offer_sent: "Offer sent", accepted: "Accepted", declined: "Declined", not_selected: "Not selected",
} as const;
export type InterviewStatus = keyof typeof INTERVIEW_STATUSES;
/** Interview start times on the form: every 15 minutes, 8:00 a.m. to 9:45 p.m., Toronto time. */
export const TIME_SLOTS = Array.from({ length: 56 }, (_, i) => {
  const h = 8 + Math.floor(i / 4), m = (i % 4) * 15;
  const value = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  return { value, label: `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "a.m." : "p.m."}` };
});
export type InterviewDecision = keyof typeof INTERVIEW_DECISIONS;

export type RepScore = { reviewer_id: string; name: string; areas: number[]; total: number; note: string };
export type RepReviewer = { id: string; name: string };
export type RepTrackerRow = {
  id: string; name: string; year: string; program: string; hours: string; dates: string;
  average: number | null; scores: RepScore[];
  interviewer_id: string | null; interviewer: string | null; interview_at: string | null;
  status: InterviewStatus; decision: InterviewDecision; note: string;
  updated_at: string | null; updated_by: string | null;
};
export type RepTracker = {
  can_close_round: boolean;
  application_count: number;
  reviewers: RepReviewer[];
  rows: RepTrackerRow[];
  dropped: { id: string; name: string; decision: InterviewDecision; note: string; updated_at: string }[];
  waitlist: { id: string; name: string; year: string; program: string; average: number; scored_by: number }[];
};
/** One tracked applicant (api.rep_tracked); null for anyone the tracker does not show. */
export type RepTracked = {
  shortlisted: boolean; scores: RepScore[];
  interviewer_id: string | null; interview_at: string | null;
  status: InterviewStatus; decision: InterviewDecision; note: string;
  reviewers: RepReviewer[];
} | null;

export type RepApplicationFull = {
  id: string; name: string; western_email: string; program: string; year: string; residence: string; social: string;
  why: string; company: string; event_idea: string; show_up: string; reach: string; link: string;
  hours: string; dates: string; exec_next: string; anything: string; heard: string; submitted_at: string;
};
export type RepReview = {
  application: RepApplicationFull;
  mine: { areas: number[]; total: number; note: string } | null;
  /** Your score can no longer change: someone else has scored too, so theirs are open to you. */
  locked: boolean;
  others: { name: string; areas: number[]; total: number; note: string }[];
  shortlisted: boolean | null;
  shortlist_count: number;
  prev_id: string | null;
  next_id: string | null;
};
