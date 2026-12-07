"use client";

/**
 * First Year Rep interviews in WEC OS (/os/applications), laid out to his sketch
 * of 30 Nov 2026: applicant (year, program) | interviewer | time slot | status |
 * decision. No scores on the list; the applicant's own page has them.
 *
 * Applicants book their own time on joinwec.ca/apply/first-year-rep/interview,
 * which fills in the interviewer and the time. Status and decision are picked by
 * hand. ⛔ WEC OS never emails an applicant: the interviewer sends the meeting
 * link from their own mailbox and presses "Email sent".
 *
 * Every check is in the database (20261130000200_rep_booking.sql).
 */
import Link from "next/link";
import { useState } from "react";
import { useFormStatus } from "react-dom";
import { ActionForm, SubmitButton } from "@/components/os/ActionForm";
import { Panel } from "@/components/os/ui";
import { promoteRep, releaseRep, updateRepInterview } from "@/lib/os/actions/hiring";
import { formatDateTime } from "@/lib/os/format";
import {
  INTERVIEW_DECISIONS, INTERVIEW_STATUSES, NOTE_MAX, STATUS_STEP,
  type InterviewDecision, type InterviewStatus, type RepTracker, type RepTrackerRow,
} from "@/lib/repReview";
import type { ActionResult } from "@/lib/os/types";
import "@/styles/os-applications.css";

type Action = (state: ActionResult, fd: FormData) => Promise<ActionResult>;
/** The writes the tracker makes; the local preview swaps in pretend ones. */
export type TrackerActions = { update: Action; release: Action; promote: Action };
const LIVE: TrackerActions = { update: updateRepInterview, release: releaseRep, promote: promoteRep };

const DECISION_TONE: Record<InterviewDecision, string> = { pending: "plain", pick: "info", offer_sent: "warn", accepted: "good", declined: "bad", not_selected: "bad" };

export const DecisionPill = ({ value }: { value: InterviewDecision }) =>
  <span className={`os-pill os-tone-${DECISION_TONE[value]}`}>{INTERVIEW_DECISIONS[value]}</span>;

/** Three segments: booked, link sent, interviewed. Red for no-show and needs-to-rebook. */
export function StatusBar({ value }: { value: InterviewStatus }) {
  const step = STATUS_STEP[value];
  const bad = value === "no_show" || value === "rebook";
  return (
    <span className={`os-rep-bar${bad ? " is-bad" : ""}`} role="img" aria-label={`Status: ${INTERVIEW_STATUSES[value]}`}>
      {[1, 2, 3].map(i => <i key={i} className={i <= step ? "is-on" : ""} />)}
    </span>
  );
}

/** "Thu, Dec 3 · 2:00 p.m." in Toronto time. */
export const slotLabel = (iso: string) => {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", weekday: "short", month: "short", day: "numeric" }).format(d);
  const time = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", hour: "numeric", minute: "2-digit" }).format(d);
  return `${day} · ${time}`;
};

function Saving() {
  const { pending } = useFormStatus();
  return pending ? <small className="os-muted"> Saving...</small> : null;
}

/** A dropdown that saves the moment it changes; only its own field is sent. */
function PickAndSave({ id, name, value, choices, label, action }: {
  id: string; name: "status" | "decision"; value: string; choices: Record<string, string>; label: string; action: Action;
}) {
  return (
    <ActionForm action={action} ariaLabel={`${label} for this applicant`}>
      <input type="hidden" name="id" value={id} />
      <select name={name} defaultValue={value} aria-label={label} className="os-rep-pick"
              onChange={e => e.currentTarget.form?.requestSubmit()}>
        {Object.entries(choices).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <Saving />
    </ActionForm>
  );
}

function MeetingLink({ row, action }: { row: RepTrackerRow; action: Action }) {
  const [editing, setEditing] = useState(false);
  if (row.meeting_url && !editing) {
    return (
      <span className="os-rep-link">
        <a className="os-btn os-btn-ghost" href={row.meeting_url} target="_blank" rel="noopener noreferrer">Join meeting</a>
        <button type="button" className="os-rep-textbtn" onClick={() => setEditing(true)}>Change link</button>
      </span>
    );
  }
  return (
    <ActionForm action={action} ariaLabel="Meeting link">
      <input type="hidden" name="id" value={row.id} />
      <div className="os-rep-linkform">
        <input name="meeting_url" type="url" defaultValue={row.meeting_url} placeholder="Paste the meeting link (optional)" aria-label="Meeting link" />
        <SubmitButton variant="ghost">Save link</SubmitButton>
      </div>
    </ActionForm>
  );
}

function ReleaseButton({ row, action }: { row: RepTrackerRow; action: Action }) {
  return (
    <ActionForm action={action} ariaLabel="Release this booking"
                confirm={`Release ${row.name}'s time? The slot is removed so nobody else books it, and they are marked "Needs to rebook". Email them yourself to pick a new time.`}>
      <input type="hidden" name="id" value={row.id} />
      <button type="submit" className="os-rep-textbtn">Can&apos;t make it: release</button>
    </ActionForm>
  );
}

/** Status bar, status dropdown, "Email sent", the meeting link and release: the daily job, on the row. */
function StatusCell({ row, actions }: { row: RepTrackerRow; actions: TrackerActions }) {
  return (
    <div className="os-rep-status">
      <StatusBar value={row.status} />
      <PickAndSave id={row.id} name="status" value={row.status} choices={INTERVIEW_STATUSES} label="Status" action={actions.update} />
      {row.status === "booked" ? (
        <ActionForm action={actions.update} ariaLabel="Mark the link as sent">
          <input type="hidden" name="id" value={row.id} />
          <input type="hidden" name="status" value="link_sent" />
          <SubmitButton>Email sent</SubmitButton>
        </ActionForm>
      ) : null}
      {row.interview_at ? <MeetingLink row={row} action={actions.update} /> : null}
      {row.interview_at ? <ReleaseButton row={row} action={actions.release} /> : null}
    </div>
  );
}

export function TrackerTable({ tracker, detailBase = "/os/applications/", actions = LIVE }: {
  tracker: RepTracker; detailBase?: string; actions?: TrackerActions;
}) {
  const [onlyMine, setOnlyMine] = useState(false);
  const rows = onlyMine ? tracker.rows.filter(r => r.mine) : tracker.rows;
  return (
    <Panel title={`The shortlist (${tracker.rows.length})`}
           action={<label className="os-check"><input type="checkbox" checked={onlyMine} onChange={e => setOnlyMine(e.target.checked)} /><span>Only my interviews</span></label>}>
      {rows.length === 0 ? <p className="os-muted">{onlyMine ? "No one has booked with you yet." : "No one is on the shortlist."}</p> : (
        <div className="os-table-wrap" tabIndex={0} role="group" aria-label="Shortlisted applicants">
          <table className="os-table os-rep-table">
            <thead>
              <tr>
                <th scope="col">Applicant</th><th scope="col">Interviewer</th><th scope="col">Time slot</th>
                <th scope="col">Status</th><th scope="col">Decision</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={`${r.id}-${r.updated_at ?? ""}`} className={r.mine ? "is-mine" : undefined}>
                  <td>
                    <Link href={`${detailBase}${r.id}`}>{r.name}</Link>
                    <small className="os-muted os-block">{r.year} · {r.program}</small>
                    {r.note ? <small className="os-block">{r.note}</small> : null}
                  </td>
                  <td>{r.interviewer ? (r.mine ? <strong>You</strong> : r.interviewer) : <span className="os-muted">None yet</span>}</td>
                  <td>
                    {r.interview_at
                      ? <span className={r.mine ? "os-rep-time is-mine" : "os-rep-time"}>{slotLabel(r.interview_at)}</span>
                      : <span className="os-muted">{r.status === "rebook" ? "Needs a new time" : "No time yet"}</span>}
                  </td>
                  <td><StatusCell row={r} actions={actions} /></td>
                  <td><PickAndSave id={r.id} name="decision" value={r.decision} choices={INTERVIEW_DECISIONS} label="Decision" action={actions.update} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

/** The interview block on the applicant's own page: the same controls as the row, plus the note. */
export function InterviewPanel({ row, actions = LIVE }: { row: RepTrackerRow; actions?: TrackerActions }) {
  return (
    <div className="os-stack">
      <h2>Interview</h2>
      <dl className="os-rep-facts">
        <div><dt className="os-muted">Interviewer</dt><dd>{row.interviewer ? (row.mine ? "You" : row.interviewer) : "None yet"}</dd></div>
        <div><dt className="os-muted">Time slot</dt><dd>{row.interview_at ? slotLabel(row.interview_at) : row.status === "rebook" ? "Needs a new time" : "No time yet"}</dd></div>
      </dl>
      <div><p className="os-muted">Status</p><StatusCell row={row} actions={actions} /></div>
      <div><p className="os-muted">Decision</p><PickAndSave id={row.id} name="decision" value={row.decision} choices={INTERVIEW_DECISIONS} label="Decision" action={actions.update} /></div>
      <ActionForm action={actions.update} ariaLabel="Note">
        <input type="hidden" name="id" value={row.id} />
        <label className="os-field">Note (one line, only reviewers see it)
          <input name="note" defaultValue={row.note} maxLength={NOTE_MAX} />
        </label>
        <SubmitButton variant="ghost">Save note</SubmitButton>
      </ActionForm>
    </div>
  );
}

/** The send-order rule: offers first, and "not selected" emails only once everyone picked has accepted. */
export function SendOrder({ tracker }: { tracker: RepTracker }) {
  const picks = tracker.rows.filter(r => r.decision === "pick" || r.decision === "offer_sent");
  const notSelected = tracker.rows.filter(r => r.decision === "not_selected").length + tracker.dropped.filter(d => d.decision === "not_selected").length;
  if (picks.length && notSelected) {
    return <p className="os-note os-rep-warn" role="alert"><strong>Hold the &quot;not selected&quot; emails.</strong> {picks.length} picked {picks.length === 1 ? "person has" : "people have"} not accepted yet. If one declines, the next person on the waitlist must not have been turned down already.</p>;
  }
  if (picks.length) {
    return <p className="os-note">Offers go out first. Send &quot;not selected&quot; emails only after everyone picked has accepted. Setting a decision to Accepted hands that rep to the VP Operations to onboard.</p>;
  }
  return null;
}

/** The link to send the shortlist, the close date, and how many times are left. */
export function BookingLink({ tracker, url }: { tracker: RepTracker; url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="os-note os-rep-booking">
      <p><strong>Booking page for the shortlist:</strong> <a href={url} target="_blank" rel="noopener noreferrer">{url}</a>{" "}
        <button type="button" className="os-rep-textbtn" onClick={() => { void navigator.clipboard?.writeText(url); setCopied(true); }}>{copied ? "Copied" : "Copy link"}</button>
      </p>
      <p className="os-muted">
        They sign in with the email they applied with and their last name. Booking closes {formatDateTime(tracker.closes_at)}, and never inside 3 hours of a slot.
        {" "}Open times left: {tracker.slots.map(s => `${s.name} ${s.free}`).join(" · ") || "none"}.
        {" "}WEC OS never emails applicants: send the meeting link yourself.
      </p>
    </div>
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
                          confirm={`Move ${w.name} onto the shortlist? The person they replace comes off it (and loses their booked time), with the reason you picked on record.`}>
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
