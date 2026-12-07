"use client";

/**
 * Content team hiring in WEC OS (/os/content-hiring): the applicant list with
 * search, filters and sorting; the review form and resume viewer on each
 * applicant's own page; and the danger zone (form on or off, close the round).
 *
 * The database decides who sees any of it (content_hiring.review, the VP Content
 * seat). See supabase/migrations/20261207000200_content_review.sql.
 */
import Link from "next/link";
import { useMemo, useState } from "react";
import { ActionForm, SubmitButton } from "@/components/os/ActionForm";
import { Panel } from "@/components/os/ui";
import { closeContentRound, saveContentReview, setContentOpen } from "@/lib/os/actions/contentHiring";
import { toLocalInput } from "@/lib/os/format";
import type { ActionResult } from "@/lib/os/types";
import {
  CONTENT_HIRING_PATH, CONTENT_NOTES_MAX, CONTENT_STATUSES, STATUS_TONE, torontoDate, torontoDateTime,
  type ContentApplicationFull, type ContentListRow, type ContentStatus,
} from "@/lib/contentReview";
import "@/styles/os-applications.css";
import "@/styles/os-content-hiring.css";

export const StatusPill = ({ value }: { value: ContentStatus }) => (
  <span className={`os-pill os-tone-${STATUS_TONE[value]}`}>{CONTENT_STATUSES[value]}</span>
);

export const Rating = ({ value }: { value: number | null }) =>
  value === null ? <span className="os-muted">Not rated</span> : (
    <span className="os-ch-rating" aria-label={`${value} out of 5`}>
      {[1, 2, 3, 4, 5].map(n => <i key={n} className={n <= value ? "is-on" : undefined} />)}
      <span>{value} / 5</span>
    </span>
  );

type Sort = "newest" | "oldest" | "rating" | "name" | "interview";

export function ContentList({ rows, base = CONTENT_HIRING_PATH }: { rows: ContentListRow[]; base?: string }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"" | "active" | ContentStatus>("");
  const [year, setYear] = useState("");
  const [sort, setSort] = useState<Sort>("newest");
  const years = useMemo(() => [...new Set(rows.map(r => r.year))].sort(), [rows]);
  const counts = useMemo(() => {
    const c = {} as Record<ContentStatus, number>;
    for (const r of rows) c[r.status] = (c[r.status] ?? 0) + 1;
    return c;
  }, [rows]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = rows.filter(r =>
      (!needle || r.name.toLowerCase().includes(needle) || r.program.toLowerCase().includes(needle))
      && (!year || r.year === year)
      && (!status || (status === "active" ? !["declined", "not_selected"].includes(r.status) : r.status === status)));
    return [...list].sort((a, b) => {
      switch (sort) {
        case "oldest": return a.submitted_at.localeCompare(b.submitted_at);
        case "rating": return (b.rating ?? 0) - (a.rating ?? 0) || b.submitted_at.localeCompare(a.submitted_at);
        case "name": return a.name.localeCompare(b.name);
        case "interview": return (a.interview_at ?? "9999").localeCompare(b.interview_at ?? "9999");
        default: return b.submitted_at.localeCompare(a.submitted_at);
      }
    });
  }, [rows, q, status, year, sort]);

  return (
    <div className="os-stack-lg">
      <div className="os-ch-pipeline" role="group" aria-label="Filter by status">
        <button type="button" className={status === "" ? "is-on" : undefined} onClick={() => setStatus("")}>All <b>{rows.length}</b></button>
        {(Object.keys(CONTENT_STATUSES) as ContentStatus[]).map(s => (
          <button key={s} type="button" className={status === s ? "is-on" : undefined} onClick={() => setStatus(status === s ? "" : s)}>
            {CONTENT_STATUSES[s]} <b>{counts[s] ?? 0}</b>
          </button>
        ))}
      </div>

      <div className="os-ch-filters">
        <label className="os-field os-ch-search"><span>Search</span>
          <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Name or program" />
        </label>
        <label className="os-field"><span>Status</span>
          <select value={status} onChange={e => setStatus(e.target.value as typeof status)}>
            <option value="">Everyone</option>
            <option value="active">Still in the running</option>
            {(Object.keys(CONTENT_STATUSES) as ContentStatus[]).map(s => <option key={s} value={s}>{CONTENT_STATUSES[s]}</option>)}
          </select>
        </label>
        <label className="os-field"><span>Year</span>
          <select value={year} onChange={e => setYear(e.target.value)}>
            <option value="">All years</option>
            {years.map(y => <option key={y}>{y}</option>)}
          </select>
        </label>
        <label className="os-field"><span>Sort by</span>
          <select value={sort} onChange={e => setSort(e.target.value as Sort)}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="rating">Rating, highest first</option>
            <option value="interview">Interview time, soonest first</option>
            <option value="name">Name</option>
          </select>
        </label>
      </div>

      <Panel title={`Applicants (${shown.length}${shown.length !== rows.length ? ` of ${rows.length}` : ""})`}>
        {rows.length === 0 ? <p className="os-muted">No applications yet.</p>
          : shown.length === 0 ? <p className="os-muted">No one matches these filters.</p> : (
          <div className="os-table-wrap" tabIndex={0} role="group" aria-label="Applicants">
            <table className="os-table os-ch-table">
              <thead><tr>
                <th scope="col">Applicant</th><th scope="col" className="os-wide-only">Program</th>
                <th scope="col">Status</th><th scope="col">Rating</th><th scope="col">Interview</th>
              </tr></thead>
              <tbody>
                {shown.map(a => (
                  <tr key={a.id}>
                    <td>
                      <Link href={`${base}/${a.id}`}>{a.name}</Link>
                      <small className="os-muted os-block">{a.year} · applied {torontoDate(a.submitted_at)}</small>
                    </td>
                    <td className="os-wide-only">{a.program}</td>
                    <td><StatusPill value={a.status} /></td>
                    <td><Rating value={a.rating} /></td>
                    <td>{a.interview_at ? torontoDateTime(a.interview_at) : <span className="os-muted">Not booked</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

// The action is passed in only by the local demo; WEC OS uses the real one.
export function ContentReviewForm({ a, action = saveContentReview }: {
  a: ContentApplicationFull; action?: (state: ActionResult, fd: FormData) => Promise<ActionResult>;
}) {
  // Controlled, so React's reset after a form action never wipes what was picked.
  const [status, setStatus] = useState<ContentStatus>(a.status);
  const [rating, setRating] = useState<number | null>(a.rating);
  const [when, setWhen] = useState(toLocalInput(a.interview_at));
  const [notes, setNotes] = useState(a.notes);
  return (
    <ActionForm action={action} ariaLabel="Your review">
      <input type="hidden" name="id" value={a.id} />
      <fieldset className="os-fieldset">
        <legend>Review</legend>
        <div className="os-stack">
          <label className="os-field"><span>Status</span>
            <select name="status" value={status} onChange={e => setStatus(e.target.value as ContentStatus)}>
              {(Object.keys(CONTENT_STATUSES) as ContentStatus[]).map(s => <option key={s} value={s}>{CONTENT_STATUSES[s]}</option>)}
            </select>
            <small>
              {status === "accepted"
                ? "Accepted hands this person to the VP Operations to onboard: their name, Western email and role go over when you save."
                : "Set Accepted once they say yes. That hands them to the VP Operations to onboard."}
            </small>
          </label>
          <div className="os-field">
            <span id="ch-rating">Rating</span>
            <input type="hidden" name="rating" value={rating ?? ""} />
            <div className="os-ch-rate" role="group" aria-labelledby="ch-rating">
              {[1, 2, 3, 4, 5].map(n => (
                <button key={n} type="button" aria-pressed={rating === n} className={rating !== null && n <= rating ? "is-on" : undefined}
                        onClick={() => setRating(rating === n ? null : n)}>{n}</button>
              ))}
              <span className="os-muted">{rating === null ? "Not rated" : `${rating} / 5 (press again to clear)`}</span>
            </div>
          </div>
          <label className="os-field"><span>Interview time</span>
            <input type="datetime-local" name="interview_at" value={when} onChange={e => setWhen(e.target.value)} />
            <small>Book it in your Calendly as usual, then put the time here so the list shows it.</small>
          </label>
          <label className="os-field"><span>Notes (only people who can see this page read them)</span>
            <textarea name="notes" rows={5} maxLength={CONTENT_NOTES_MAX} value={notes} onChange={e => setNotes(e.target.value)}
                      placeholder="Strong portfolio, asked about Canva and Premiere" />
          </label>
          <div className="os-row"><SubmitButton>Save review</SubmitButton></div>
          {a.reviewed_at ? <p className="os-muted">Last saved {torontoDateTime(a.reviewed_at)}{a.reviewed_by ? ` by ${a.reviewed_by}` : ""}.</p> : null}
        </div>
      </fieldset>
    </ActionForm>
  );
}

export function ResumeViewer({ src, name }: { src: string; name: string }) {
  return (
    <Panel title="Resume" action={(
      <div className="os-row">
        <a className="os-btn os-btn-ghost" href={src} target="_blank" rel="noopener noreferrer">Open in a new tab</a>
        <a className="os-btn os-btn-ghost" href={`${src}${src.includes("?") ? "&" : "?"}download`}>Download</a>
      </div>
    )}>
      <div className="os-ch-resume">
        {/* Sits under the frame: covered as soon as the PDF draws. A PDF frame does
            not reliably fire onLoad, so no state is tied to it. */}
        <p className="os-muted os-ch-resume-wait">Loading the resume...</p>
        <iframe src={src} title={`${name}'s resume`} />
      </div>
      <p className="os-muted">Each opening of a resume is recorded. The link inside works for one minute.</p>
    </Panel>
  );
}

// Folded shut by default and set apart in red at the bottom of the page, so
// nothing in it can be pressed by accident.
type Act = (state: ActionResult, fd: FormData) => Promise<ActionResult>;

// The actions are passed in only by the local demo; WEC OS uses the real ones.
export function ContentDangerZone({ open, count, setOpenAction = setContentOpen, closeAction = closeContentRound }: {
  open: boolean; count: number; setOpenAction?: Act; closeAction?: Act;
}) {
  return (
    <details className="os-danger-zone">
      <summary>Danger zone <span className="os-muted">Content team applications</span></summary>
      <div className="os-stack-lg">
        <div className="os-stack">
          <h3>{open ? "Stop new applications" : "Reopen applications"}</h3>
          <p>
            The form is <strong>{open ? "open" : "closed"}</strong>.{" "}
            {open
              ? "Closing it takes the Content team card off /apply and /links and the form refuses new applications. Everyone who already applied stays here."
              : "Reopening puts the form back on /apply and /links."}
          </p>
          <ActionForm action={setOpenAction} ariaLabel={open ? "Close the form" : "Open the form"}
                      confirm={open ? "Close the Content team form? No one can apply until you reopen it." : undefined}>
            <input type="hidden" name="open" value={open ? "false" : "true"} />
            <div className="os-row"><SubmitButton variant={open ? "danger" : "primary"}>{open ? "Close the form" : "Reopen the form"}</SubmitButton></div>
          </ActionForm>
        </div>
        <div className="os-stack">
          <h3>Close the round</h3>
          <p>Do this only after the new team members have accepted. It deletes all {count} applications, every resume, every rating and every note, as the privacy policy promises, and closes the form. The Content hiring tab then goes away; to start the next round, open this page from your profile menu and reopen the form. It cannot be undone.</p>
          <ActionForm action={closeAction} ariaLabel="Close the round"
                      confirm={`Delete all ${count} applications and their resumes, and close the form? This cannot be undone.`}>
            <div className="os-stack">
              <label className="os-field"><span>Type DELETE to confirm</span>
                <input name="confirm" autoComplete="off" spellCheck={false} />
              </label>
              <div className="os-row"><SubmitButton variant="danger">Close the round and delete everything</SubmitButton></div>
            </div>
          </ActionForm>
        </div>
      </div>
    </details>
  );
}
