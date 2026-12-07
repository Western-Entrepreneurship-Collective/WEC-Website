/**
 * WEC Content team applications, 2026-27: the questions and the checks.
 *
 * The same file is read by the form (src/components/sections/ContentApplicationForm.tsx)
 * and by the server route (src/app/api/content-applications/route.ts), so the
 * browser and the server can never disagree about what counts as valid.
 *
 * The questions are Sami's, 7 Dec 2026, as he wrote them. Added by Claude, for him
 * to approve: the Western email (without it nobody can be replied to) and the year
 * as its own choice (his "Program and year" is split in two, like the rep form).
 *
 * The resume is a PDF upload, checked here for name, type and size and again on the
 * server for its real contents (src/lib/contentApplicationsServer.ts).
 */
import { checkField, emailProblem, linkProblem, words, type FieldKind } from "@/lib/execApplications";

export { HONEYPOT } from "@/lib/execApplications";
export { CONTENT_APPLICATIONS_API, CONTENT_APPLICATIONS_PATH } from "@/lib/applyRoutes";
export { words };

export const CONTENT_YEARS = ["1st Year", "2nd Year", "3rd Year", "4th Year", "Graduate", "Other"];

/** 4 MB: Vercel refuses a request body over 4.5 MB, and the answers ride along with the file. */
export const RESUME_MAX_BYTES = 4 * 1024 * 1024;
export const RESUME_FIELD = "resume";

export type ContentFieldId =
  | "name" | "westernEmail" | "program" | "year"
  | "about" | "experience" | "tools" | "lowSignups"
  | "otherClubs";

export type ContentQuestion = {
  id: ContentFieldId;
  label: string;
  req: boolean;
  kind: FieldKind;
  rule?: "western" | "any";
  placeholder?: string;
  hint?: string;
  choices?: string[];
  max?: number;
};

export type ContentStage = { key: "about" | "content" | "more"; title: string; heading: string; sub: string; qs: ContentQuestion[] };

export const CONTENT_STAGES: ContentStage[] = [
  {
    key: "about", title: "About you", heading: "Let's get to know you.",
    sub: "For Western students in any program or year.",
    qs: [
      { id: "name", label: "Full name", req: true, kind: "text", placeholder: "Amara Osei" },
      { id: "westernEmail", label: "Western email", req: true, kind: "email", rule: "western", placeholder: "you@uwo.ca", hint: "We reply here." },
      { id: "program", label: "Program", req: true, kind: "text", placeholder: "MIT, BMOS, Science, Engineering" },
      { id: "year", label: "Year of study", req: true, kind: "select", choices: CONTENT_YEARS },
    ],
  },
  {
    key: "content", title: "Content", heading: "Tell us how you make things.",
    sub: "Short and specific beats long and polished. No experience is too small.",
    qs: [
      { id: "about", label: "Tell me a bit about yourself and why you're interested in joining WEC's content team.", req: true, kind: "long", max: 150 },
      { id: "experience", label: "What experience do you have with content creation, graphic design or social media management?", req: true, kind: "long", max: 150 },
      { id: "tools", label: "What platforms or editing tools are you comfortable using?", req: true, kind: "long", max: 75, hint: "For example Canva, CapCut, Figma, Photoshop, Premiere, Instagram, TikTok." },
      { id: "lowSignups", label: "We have an event in three days with very low registration. What content would you create to increase sign-ups?", req: true, kind: "long", max: 150 },
    ],
  },
  {
    key: "more", title: "Last things", heading: "Almost done.",
    sub: "One more question, then your resume.",
    qs: [
      { id: "otherClubs", label: "Are you involved in any other clubs/extracurriculars?", req: true, kind: "long", max: 75, hint: "A list is fine. \"None\" is a fine answer too." },
    ],
  },
];

export const CONTENT_QUESTIONS: ContentQuestion[] = CONTENT_STAGES.flatMap(s => s.qs);

export type ContentApplication = Record<ContentFieldId, string>;
export type ContentErrors = Partial<Record<ContentFieldId | "resume", string>>;

export function blankContent(): ContentApplication {
  const v = {} as ContentApplication;
  for (const q of CONTENT_QUESTIONS) v[q.id] = "";
  return v;
}

function checkOne(q: ContentQuestion, value: string | undefined): string | null {
  const text = String(value ?? "").trim();
  if (!q.req && !text) return null;
  if (q.kind === "email") return emailProblem(text, q.rule ?? "any");
  if (q.kind === "url") return linkProblem(text, q.req);
  return checkField({ kind: q.kind, req: q.req, choices: q.choices, max: q.max }, text);
}

export function checkContentStage(stage: ContentStage, v: ContentApplication): ContentErrors {
  const errors: ContentErrors = {};
  for (const q of stage.qs) {
    const problem = checkOne(q, v[q.id]);
    if (problem) errors[q.id] = problem;
  }
  return errors;
}

export function checkContentApplication(v: ContentApplication): ContentErrors {
  return Object.assign({}, ...CONTENT_STAGES.map(s => checkContentStage(s, v)));
}

/** The resume as the browser sees it: a name, a type and a size. The server also reads the first bytes. */
export function resumeProblem(file: { name: string; type: string; size: number } | null): string | null {
  if (!file || !file.size) return "Attach your resume as a PDF.";
  if (!/\.pdf$/i.test(file.name) || (file.type && file.type !== "application/pdf")) return "Your resume must be a PDF. In Word or Google Docs: File, then Download or Save as PDF.";
  if (file.size > RESUME_MAX_BYTES) return "Your resume is over 4 MB. Save it as a smaller PDF and try again.";
  return null;
}

/** Pulls exactly the known fields out of an untrusted object, as trimmed strings. Anything else is dropped. */
export function cleanContentSubmission(body: unknown): ContentApplication | null {
  if (!body || typeof body !== "object") return null;
  const raw = body as Record<string, unknown>;
  const v = blankContent();
  for (const q of CONTENT_QUESTIONS) {
    const value = raw[q.id];
    if (value != null && typeof value !== "string") return null;
    v[q.id] = String(value ?? "").trim();
  }
  return v;
}
