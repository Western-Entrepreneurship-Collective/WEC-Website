import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/os/ActionForm";
import { EventFinance } from "@/components/os/EventFinance";
import { Field, Hidden, Meter, Panel, Pill, Person, Section, Status } from "@/components/os/ui";
import { archiveEvent, decideEvent, rescheduleEvent, setEventStatus, setRegistrationLink, submitEvent } from "@/lib/os/actions/work";
import { can, getDirectory, nameLookup, requireMe } from "@/lib/os/dal";
import { daysUntil, decisionLabel, formatDateTime, shortDue, toLocalInput } from "@/lib/os/format";
import { createClient, rpc } from "@/lib/os/supabase";

export const metadata: Metadata = { title: "Event" };

type HandIn = {
  task_id: string; department_name: string; task_title: string; label: string; kind: string; required: boolean; due_at: string | null;
  task_status: string; submitted_at: string | null; submitted_by_name: string | null; link_url: string | null; body: string | null;
  attachment_id: string | null; file_name: string | null; can_open_task: boolean;
};
type TeamRow = { project_id: string; department_name: string; lead_name: string | null; progress: number; can_open: boolean; next_title: string | null; next_due: string | null; overdue_tasks: number };

function teamStatus(r: TeamRow) {
  if (r.overdue_tasks > 0) return { tone: "bad", text: "Behind" };
  if (!r.lead_name) return { tone: "warn", text: "Needs a lead" };
  if (r.progress === 0) return { tone: "plain", text: "Not started" };
  return { tone: "good", text: "On track" };
}

const NEEDS: [string, string][] = [
  ["requires_speakers", "External guests"], ["requires_registration", "Registration"], ["requires_member_participation", "Member participation"], ["requires_sponsorship", "Sponsorship"],
  ["requires_finance", "Financial management"], ["requires_communications", "Formal communications"], ["requires_founder_support", "Founder programming"], ["requires_media", "Media capture"], ["requires_logistics", "Logistics"],
];
const WEEKS: Record<string, number> = { A: 4, B: 3, C: 2 };

export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireMe();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: event } = await supabase.from("events").select("*").eq("id", id).maybeSingle();
  if (!event) notFound();
  const nameOf = nameLookup(await getDirectory());
  const [leads, departments, guests, approvals, rows, readiness, handIns] = await Promise.all([
    supabase.from("event_leads").select("executive_id").eq("event_id", id),
    supabase.from("event_departments").select("departments(name)").eq("event_id", id),
    supabase.from("event_guests").select("*").eq("event_id", id),
    supabase.from("approvals").select("*").eq("entity_type", "event").eq("entity_id", id).order("created_at"),
    rpc<TeamRow[]>("event_team_progress", { p_event: id }),
    rpc<number>("event_readiness", { p_event: id }),
    rpc<HandIn[]>("event_deliverables", { p_event: id }),
  ]);
  const untilEvent = Math.max(Math.ceil(daysUntil(event.starts_at)), 0);
  const eventDays = untilEvent === 0 ? "Today" : `${untilEvent} day${untilEvent === 1 ? "" : "s"} away`;
  const editable = ["draft", "changes_requested"].includes(event.status) && can(me, "event.submit");
  const live = ["approved", "in_progress"].includes(event.status);
  const leadTimeShort = daysUntil(event.starts_at) < WEEKS[event.tier] * 7;
  const needs = NEEDS.filter(([k]) => (event as unknown as Record<string, unknown>)[k]).map(([, l]) => l);

  const behind = rows.filter(r => r.overdue_tasks > 0);
  // A server component renders once per request, so this is that request's time.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const handInState = (d: HandIn) => d.submitted_at ? { tone: "good", text: "Handed in" }
    : d.due_at && new Date(d.due_at).getTime() < now ? { tone: "bad", text: "Late" } : { tone: "warn", text: "Not yet" };
  return (
    <div className="os-page">
      <nav className="os-crumbs" aria-label="You are here"><Link href="/os/events">Events</Link></nav>
      <header className="os-event-head">
        <div className="os-date-block" aria-hidden="true"><span>{new Intl.DateTimeFormat("en-CA", { month: "short", timeZone: "America/Toronto" }).format(new Date(event.starts_at))}</span><strong>{new Intl.DateTimeFormat("en-CA", { day: "numeric", timeZone: "America/Toronto" }).format(new Date(event.starts_at))}</strong></div>
        <div>
          <h1>{event.name}</h1>
          <p>{[formatDateTime(event.starts_at), event.location, `Tier ${event.tier}`, live ? eventDays : null].filter(Boolean).join(" · ")}</p>
          <div className="os-row os-wrap os-head-meta"><Pill value={event.status} />{editable ? <Link className="os-btn os-btn-ghost" href={`/os/events/${id}/edit`}>Edit</Link> : null}</div>
        </div>
        {live || event.status === "completed" ? (
          <div className="os-ring-wrap">
            <svg width="72" height="72" viewBox="0 0 84 84" role="img" aria-label={`${readiness}% ready`}><circle cx="42" cy="42" r="36" fill="none" stroke="#EDE9F1" strokeWidth="10" /><circle cx="42" cy="42" r="36" fill="none" stroke="#034638" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${(readiness / 100) * 226} 226`} transform="rotate(-90 42 42)" /></svg>
            <span><strong>{readiness}%</strong><small>ready</small></span>
          </div>
        ) : null}
      </header>
      {editable && leadTimeShort ? <p className="os-note">Tier {event.tier} events plan over {WEEKS[event.tier]} weeks and this date is closer than that. Tasks whose dates have passed will be due the day the event is approved.</p> : null}
      {editable ? (
        <ActionForm action={submitEvent} className="os-row"><Hidden name="id" value={id} /><SubmitButton>Send to the President</SubmitButton></ActionForm>
      ) : null}
      {event.status === "submitted" && can(me, "event.approve") ? (
        <Panel title="Your decision">
          <p className="os-muted">Approval puts this on the Core Calendar and generates its projects and tasks.</p>
          <ActionForm action={decideEvent} className="os-stack">
            <Hidden name="id" value={id} />
            <Field label="Note" hint="Required if you are asking for changes."><textarea name="note" rows={2} /></Field>
            <div className="os-row os-wrap">
              <SubmitButton name="decision" value="approved">Approve</SubmitButton>
              <SubmitButton name="decision" value="changes_requested" variant="ghost">Request changes</SubmitButton>
              <SubmitButton name="decision" value="rejected" variant="danger">Reject</SubmitButton>
            </div>
          </ActionForm>
        </Panel>
      ) : null}

      {behind.length ? (
        <div className="os-alert">
          <strong>{behind.map(b => b.department_name).join(" and ")} {behind.length === 1 ? "is" : "are"} behind</strong>
          <p>{behind.reduce((n, b) => n + b.overdue_tasks, 0)} overdue. Everything waiting on those tasks can&apos;t start until they&apos;re done.</p>
        </div>
      ) : null}

      <Section title="Each team's project" action={live && can(me, "project.create_event") ? <Link className="os-link" href={`/os/projects/new?event=${id}`}>Add a project</Link> : null}>
        {rows.length === 0 ? (
          <p className="os-empty">{live || event.status === "completed" ? "You can see this event, and each team's progress is shared with the people working on it." : "Projects are generated when this event is approved."}</p>
        ) : (
          <div className="os-event-teams" role="group" aria-label="Team progress">
            {rows.map(r => {
              const st = teamStatus(r);
              return (
                <article key={r.project_id} className="os-event-team">
                  <div className="os-named"><Link href={`/os/projects/${r.project_id}`}><Person name={r.lead_name ?? "Lead seat open"} title={r.department_name} /></Link><Status tone={st.tone}>{r.overdue_tasks ? `${r.overdue_tasks} overdue` : st.text}</Status></div>
                  <Meter value={r.progress} tone={r.overdue_tasks ? "bad" : undefined} />
                  <p className="os-between-line"><small>{r.next_title ? <>Next: {r.next_title}{r.next_due ? `, ${shortDue(r.next_due)}` : ""}</> : r.can_open ? "Nothing left" : "Tasks stay with the team"}</small><small>{r.progress}% done</small></p>
                </article>
              );
            })}
          </div>
        )}
      </Section>

      {handIns.length ? (
        <Section title="Deliverables">
          <p className="os-muted">What each team hands in for this event. Everyone working on it can see these.</p>
          <div className="os-table-wrap" tabIndex={0} role="group" aria-label="Deliverables">
            <table className="os-overview-tasks os-deliverables-table">
              <thead><tr><th scope="col">Team</th><th scope="col">What</th><th scope="col">Due</th><th scope="col">Status</th><th scope="col">Handed in</th></tr></thead>
              <tbody>
                {handIns.map(d => {
                  const st = handInState(d);
                  return (
                    <tr key={d.task_id}>
                      <td>{d.department_name}</td>
                      <td>{d.can_open_task ? <Link className="os-link" href={`/os/tasks/${d.task_id}`}>{d.label}</Link> : d.label}</td>
                      <td>{d.due_at ? shortDue(d.due_at) : "None"}</td>
                      <td><Status tone={st.tone}>{st.text}</Status></td>
                      <td>
                        {d.submitted_at ? (
                          <>
                            {d.body ? <p className="os-pre">{d.body}</p> : null}
                            {d.link_url ? <p><a className="os-link" href={d.link_url} target="_blank" rel="noopener noreferrer">{d.link_url}</a></p> : null}
                            {d.attachment_id ? <p><a className="os-link" href={`/os/attachments/${d.attachment_id}`}>{d.file_name}</a></p> : null}
                            <small className="os-muted">{d.submitted_by_name ?? "Former executive"}, {shortDue(d.submitted_at)}</small>
                          </>
                        ) : <span className="os-muted">Nothing yet</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Section>
      ) : null}

      <EventFinance me={me} eventId={id} archived={event.status === "archived"} />

      <div className="os-split">
        <div className="os-stack-lg">
          <Section title="About">
            {event.description ? <p className="os-pre os-body">{event.description}</p> : null}
            {event.objectives ? <><h3>Objectives</h3><p className="os-pre os-body">{event.objectives}</p></> : null}
            {event.marketing_notes ? <><h3>Marketing</h3><p className="os-pre os-body">{event.marketing_notes}</p></> : null}
            {event.registration_notes ? <><h3>Registration</h3><p className="os-pre os-body">{event.registration_notes}</p></> : null}
            {event.sponsorship_notes ? <><h3>Sponsorship</h3><p className="os-pre os-body">{event.sponsorship_notes}</p></> : null}
            {!event.description && !event.objectives ? <p className="os-empty">No description yet.</p> : null}
          </Section>
        </div>
        <div className="os-stack-lg">
          <Panel title="Details">
            <dl className="os-dl">
              <div><dt>When</dt><dd>{formatDateTime(event.starts_at)}{event.ends_at ? ` to ${formatDateTime(event.ends_at)}` : ""}</dd></div>
              <div><dt>Where</dt><dd>{event.location || "Not set"}</dd></div>
              <div><dt>Estimated budget</dt><dd>{event.estimated_budget != null ? `$${event.estimated_budget}` : "Not set"}</dd></div>
              <div><dt>Responsible</dt><dd>{(leads.data ?? []).map(l => nameOf(l.executive_id)).join(", ") || "Not set"}</dd></div>
              <div><dt>Departments</dt><dd>{(departments.data ?? []).map(d => d.departments?.name).join(", ") || "Decided by needs"}</dd></div>
              <div><dt>Needs</dt><dd>{needs.join(", ") || "None marked"}</dd></div>
            </dl>
            {(guests.data ?? []).length ? <><h3>Guests</h3><ul className="os-list">{(guests.data ?? []).map(g => <li key={g.id}><span>{g.name}{g.role ? ` · ${g.role}` : ""}</span><Pill value={g.status} /></li>)}</ul></> : null}
          </Panel>
          {(live || event.status === "completed") && can(me, "event.edit") ? (
            <Panel title="Manage">
              <ActionForm action={rescheduleEvent} className="os-stack">
                <Hidden name="id" value={id} /><Hidden name="expected" value={event.updated_at} />
                <Field label="Starts" hint="Dates set by hand on tasks stay as they are."><input name="starts_at" type="datetime-local" defaultValue={toLocalInput(event.starts_at)} required /></Field>
                <Field label="Ends"><input name="ends_at" type="datetime-local" defaultValue={toLocalInput(event.ends_at)} /></Field>
                <div><SubmitButton variant="ghost">Reschedule</SubmitButton></div>
              </ActionForm>
              <div className="os-row os-wrap">
                {event.status === "approved" ? <ActionForm action={setEventStatus}><Hidden name="id" value={id} /><Hidden name="status" value="in_progress" /><SubmitButton variant="ghost">Mark in progress</SubmitButton></ActionForm> : null}
                {live ? <ActionForm action={setEventStatus} confirm="Mark this event as completed?"><Hidden name="id" value={id} /><Hidden name="status" value="completed" /><SubmitButton variant="ghost">Mark completed</SubmitButton></ActionForm> : null}
              </div>
            </Panel>
          ) : null}
          {!["rejected", "archived", "completed"].includes(event.status) && (can(me, "event.edit") || event.submitted_by === me.id) ? (
            <Panel title="Registration link">
              <ActionForm action={setRegistrationLink} className="os-stack">
                <Hidden name="id" value={id} />
                <Field label="Public sign-up link" hint="Shows on joinwec.ca/links once the event is approved and it is the next one. Leave empty to remove.">
                  <input name="registration_url" type="url" inputMode="url" placeholder="https://" pattern="https://.*" maxLength={500} defaultValue={event.registration_url ?? ""} />
                </Field>
                <div><SubmitButton variant="ghost">Save link</SubmitButton></div>
              </ActionForm>
            </Panel>
          ) : null}
          {["completed", "rejected"].includes(event.status) && can(me, "event.archive") ? (
            <Panel title="Close">
              <ActionForm action={archiveEvent} confirm="Archive this event and its projects? They become read-only, and nothing is deleted."><Hidden name="id" value={id} /><SubmitButton variant="ghost">Review done: archive</SubmitButton></ActionForm>
            </Panel>
          ) : null}
          <Panel title="Decision history">
            {(approvals.data ?? []).length === 0 ? <p className="os-muted">Not submitted yet.</p> : (
              <ul className="os-timeline">{(approvals.data ?? []).map(a => <li key={a.id}><span className="os-muted">{formatDateTime(a.created_at)}</span>{decisionLabel(a.decision)} by {nameOf(a.actor_id)}{a.note ? `: ${a.note}` : ""}</li>)}</ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
