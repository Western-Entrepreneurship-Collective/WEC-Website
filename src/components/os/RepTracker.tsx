"use client";

/**
 * First Year Rep interviews in WEC OS (/os/applications): the shortlisted
 * applicants with everyone's scores, who interviews them, when, how it went and
 * the decision; the waitlist under it, with "move up".
 *
 * Every check is in the database (api.rep_tracker, api.rep_set_interview and
 * api.rep_promote in 20261130000100_rep_interviews.sql). WEC OS sends no email:
 * invites and offers go out from the reviewers' own mail.
 */
import Link from "next/link";
import { Fragment, useState } from "react";
import { ActionForm, SubmitButton } from "@/components/os/ActionForm";
import { Panel } from "@/components/os/ui";
import { promoteRep, saveRepInterview } from "@/lib/os/actions/hiring";
import { formatDateTime, toLocalInput } from "@/lib/os/format";
import {
  INTERVIEW_DECISIONS, INTERVIEW_STATUSES, NOTE_MAX, TIME_SLOTS,
  type InterviewDecision, type InterviewStatus, type RepReviewer, type RepScore, type RepTracker,
} from "@/lib/repReview";
import type { ActionResult } from "@/lib/os/types";
import "@/styles/os-applications.css";

type Action = (state: ActionResult, fd: FormData) => Promise<ActionResult>;

const STATUS_TONE: Record<InterviewStatus, string> = { to_invite: "plain", invited: "warn", booked: "info", interviewed: "good", no_show: "bad" };
const DECISION_TONE: Record<InterviewDecision, string> = { pending: "plain", pick: "info", offer_sent: "warn", accepted: "good", declined: "bad", not_selected: "bad" };

export const StatusPill = ({ value }: { value: InterviewStatus }) =>
  <span className={`os-pill os-tone-${STATUS_TONE[value]}`}>{INTERVIEW_STATUSES[value]}</span>;
export const DecisionPill = ({ value }: { value: InterviewDecision }) =>
  <span className={`os-pill os-tone-${DECISION_TONE[value]}`}>{INTERVIEW_DECISIONS[value]}</span>;

const firstName = (name: string) => name.split(" ")[0];
const scoreLine = (scores: RepScore[]) => scores.map(s => `${firstName(s.name)} ${s.total}`).join(" · ");

/** The send-order rule: offers first, and "not selected" emails only once everyone picked has accepted. */
export function SendOrder({ tracker }: { tracker: RepTracker }) {
  const picks = tracker.rows.filter(r => r.decision === "pick" || r.decision === "offer_sent");
  const notSelected = tracker.rows.filter(r => r.decision === "not_selected").length + tracker.dropped.filter(d => d.decision === "not_selected").length;
  if (picks.length && notSelected) {
    return <p className="os-note os-rep-warn" role="alert"><strong>Hold the &quot;not selected&quot; emails.</strong> {picks.length} picked {picks.length === 1 ? "person has" : "people have"} not accepted yet. If one declines, the next person on the waitlist must not have been turned down already.</p>;
  }
  if (picks.length) {
    return <p className="os-note">Offers go out first. Send &quot;not selected&quot; emails only after everyone picked has accepted.</p>;
  }
  return null;
}

export function InterviewForm({ id, reviewers, value, action = saveRepInterview }: {
  id: string; reviewers: RepReviewer[]; action?: Action;
  value: { interviewer_id: string | null; interview_at: string | null; status: InterviewStatus; decision: InterviewDecision; note: string };
}) {
  // Toronto wall-clock date and time of a saved interview, split for the two fields.
  const [localDate = "", localTime = ""] = toLocalInput(value.interview_at).split("T");
  // A time saved off the 15-minute grid still shows as itself.
  const slots = localTime && !TIME_SLOTS.some(s => s.value === localTime)
    ? [...TIME_SLOTS, { value: localTime, label: localTime }].sort((a, b) => a.value.localeCompare(b.value))
    : TIME_SLOTS;
  return (
    <ActionForm action={action} ariaLabel="Interview record">
      <input type="hidden" name="id" value={id} />
      <div className="os-rep-form">
        <label className="os-field">Interviewer
          <select name="interviewer" defaultValue={value.interviewer_id ?? ""}>
            <option value="">Not set</option>
            {reviewers.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>
        <label className="os-field">Interview date
          <input name="date" type="date" defaultValue={localDate} />
        </label>
        <label className="os-field">Start time
          <select name="time" defaultValue={localTime}>
            <option value="">No time yet</option>
            {slots.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </label>
        <label className="os-field">Status
          <select name="status" defaultValue={value.status}>
            {Object.entries(INTERVIEW_STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="os-field">Decision
          <select name="decision" defaultValue={value.decision}>
            {Object.entries(INTERVIEW_DECISIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="os-field os-rep-note">Note (one line)
          <input name="note" defaultValue={value.note} maxLength={NOTE_MAX} placeholder="Booked through Calendly, Teams" />
        </label>
        <div className="os-row os-rep-note"><SubmitButton>Save</SubmitButton><span className="os-muted">Every field is optional.</span></div>
      </div>
    </ActionForm>
  );
}

export function TrackerTable({ tracker, detailBase = "/os/applications/", saveAction }: { tracker: RepTracker; detailBase?: string; saveAction?: Action }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Panel title={`The shortlist (${tracker.rows.length})`}>
      {tracker.rows.length === 0 ? <p className="os-muted">No one is on the shortlist.</p> : (
        <div className="os-table-wrap" tabIndex={0} role="group" aria-label="Shortlisted applicants">
          <table className="os-table os-rep-table">
            <thead>
              <tr>
                <th scope="col">Applicant</th><th scope="col">Average</th><th scope="col" className="os-wide-only">Scores</th>
                <th scope="col">Interview</th><th scope="col">Status</th><th scope="col">Decision</th><th scope="col"><span className="sr-only">Update</span></th>
              </tr>
            </thead>
            <tbody>
              {tracker.rows.map(r => (
                <Fragment key={r.id}>
                  <tr>
                    <td>
                      <Link href={`${detailBase}${r.id}`}>{r.name}</Link>
                      <small className="os-muted os-block">{r.year} · {r.program}</small>
                      {r.note ? <small className="os-block">{r.note}</small> : null}
                    </td>
                    <td>{r.average !== null ? `${Number(r.average).toFixed(1)} / 20` : <span className="os-muted">None</span>}</td>
                    <td className="os-wide-only">{scoreLine(r.scores)}</td>
                    <td>
                      {r.interviewer ?? <span className="os-muted">No interviewer</span>}
                      <small className="os-muted os-block">{r.interview_at ? formatDateTime(r.interview_at) : "No time yet"}</small>
                    </td>
                    <td><StatusPill value={r.status} /></td>
                    <td><DecisionPill value={r.decision} /></td>
                    <td>
                      <button type="button" className="os-btn os-btn-ghost" aria-expanded={open === r.id}
                              onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? "Close" : "Update"}</button>
                    </td>
                  </tr>
                  {open === r.id ? (
                    <tr className="os-rep-edit">
                      <td colSpan={7}>
                        <InterviewForm key={`${r.id}-${r.updated_at ?? ""}`} id={r.id} reviewers={tracker.reviewers} value={r} action={saveAction} />
                        {r.updated_by ? <p className="os-muted">Last changed by {r.updated_by} on {formatDateTime(r.updated_at)}</p> : null}
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

export function Waitlist({ tracker, promoteAction = promoteRep }: { tracker: RepTracker; promoteAction?: Action }) {
  return (
    <details className="os-panel os-rep-waitlist">
      <summary><h2>Waitlist ({tracker.waitlist.length})</h2><span className="os-muted">Best average first. Use it when someone declines or is not selected.</span></summary>
      {tracker.waitlist.length === 0 ? <p className="os-muted">No one is left on the waitlist.</p> : (
        <ol className="os-stack os-rep-wait">
          {tracker.waitlist.map((w, i) => (
            <li key={w.id}>
              <div className="os-rep-wait-head">
                <span><strong>{i + 1}. {w.name}</strong> <small className="os-muted">{w.year} · {w.program}</small></span>
                <span>{Number(w.average).toFixed(1)} / 20 <small className="os-muted">({w.scored_by} scored)</small></span>
              </div>
              <ActionForm action={promoteAction} ariaLabel={`Move ${w.name} up`}
                          confirm={`Move ${w.name} onto the shortlist? The person they replace comes off it, with the reason you picked on record.`}>
                <input type="hidden" name="in" value={w.id} />
                <div className="os-row">
                  <label className="os-field">In place of
                    <select name="out" required defaultValue="">
                      <option value="" disabled>Pick someone on the list</option>
                      {tracker.rows.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                  </label>
                  <label className="os-field">Because they
                    <select name="reason" required defaultValue="declined">
                      <option value="declined">Declined</option>
                      <option value="not_selected">Were not selected</option>
                    </select>
                  </label>
                  <SubmitButton variant="ghost">Move up</SubmitButton>
                </div>
              </ActionForm>
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}

export function Dropped({ tracker }: { tracker: RepTracker }) {
  if (!tracker.dropped.length) return null;
  return (
    <Panel title={`Taken off the list (${tracker.dropped.length})`}>
      <ul className="os-stack">
        {tracker.dropped.map(d => (
          <li key={d.id}><Link href={`/os/applications/${d.id}`}>{d.name}</Link> <DecisionPill value={d.decision} /> <small className="os-muted">{formatDateTime(d.updated_at)}</small></li>
        ))}
      </ul>
    </Panel>
  );
}
