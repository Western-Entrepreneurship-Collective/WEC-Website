/**
 * The hire handoff in WEC OS (/os/hires): everyone hired, waiting to be
 * onboarded by the VP Operations. The database side is
 * supabase/migrations/20261207000300_hire_handoff.sql.
 */

export const HIRES_PATH = "/os/hires";
export const HIRES_PERMISSION = "hires.manage";

export const HIRE_SOURCES = {
  content: "Content team form",
  rep: "First Year Rep form",
  outside: "Added by hand",
} as const;
export type HireSource = keyof typeof HIRE_SOURCES;

export type HireRow = {
  id: string; source: HireSource; name: string; western_email: string; role: string; team: string;
  hired_at: string; task_id: string | null; task_status: string | null; assignee: string | null; added_by: string | null;
  steps_done: number;
};
export type HiresList = { form_url: string | null; rows: HireRow[] };

/** Onboarded = the onboarding task is done. */
export const isOnboarded = (r: HireRow) => r.task_status === "done";

/** The onboarding steps, in order (the 28 Oct onboarding plan). All four marks the task done. */
export const HIRE_STEPS = {
  form_sent: { label: "Onboarding form sent", help: "Email them the form link." },
  form_back: { label: "Form filled in", help: "Their answers are in the club Sheet's ONBOARDING tab." },
  chat_added: { label: "Added to the team chat", help: "Add their phone number from the form." },
  calendar_added: { label: "Added to the club calendar", help: "Use the Google account from the form." },
} as const;
export type HireStep = keyof typeof HIRE_STEPS;
export const HIRE_STEP_COUNT = Object.keys(HIRE_STEPS).length;

export type HireFull = {
  id: string; source: HireSource; name: string; western_email: string; role: string; team: string;
  hired_at: string; note: string; updated_at: string;
  form_sent_at: string | null; form_back_at: string | null; chat_added_at: string | null; calendar_added_at: string | null;
  task_id: string | null; task_status: string | null; task_due_at: string | null;
  assignee: string | null; added_by: string | null; form_url: string | null;
};

export const HIRE_NOTE_MAX = 1000;
