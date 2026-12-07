/**
 * /os/hires: everyone hired, for the VP Operations to onboard. Accepted on the
 * Content hiring page or the First Year Rep tracker puts a person here by itself;
 * people hired outside WEC OS are added with the form at the bottom. Each hire's
 * own page (/os/hires/[id]) tracks the four onboarding steps and edits details.
 *
 * The database decides who sees any of it (hires.manage, the VP Operations seat).
 * See supabase/migrations/20261207000300_hire_handoff.sql.
 *
 * The actions are passed in, so the same views run on the real data and on a
 * local demo.
 */
import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/os/ActionForm";
import { AddHire, EditHire } from "@/components/os/AddHire";
import { Empty, Page, Panel, Stat } from "@/components/os/ui";
import { formatDate, formatDateTime, label } from "@/lib/os/format";
import {
  HIRES_PATH, HIRE_SOURCES, HIRE_STEPS, HIRE_STEP_COUNT, isOnboarded,
  type HireFull, type HireRow, type HireStep, type HiresList,
} from "@/lib/hires";
import type { ActionResult } from "@/lib/os/types";
import "@/styles/os-applications.css";
import "@/styles/os-hires.css";

type Action = (state: ActionResult, fd: FormData) => Promise<ActionResult>;
export type HireActions = { add: Action; update: Action; step: Action; remove: Action };

function Progress({ status, done }: { status: string | null; done: number }) {
  if (status === "done") return <span className="os-pill os-tone-good">Onboarded</span>;
  if (status === "cancelled") return <span className="os-pill os-tone-bad">Cancelled</span>;
  if (!status) return <span className="os-muted">No task</span>;
  return <span className={`os-pill os-tone-${done ? "info" : "warn"}`}>{done} of {HIRE_STEP_COUNT} steps</span>;
}

function RemoveHire({ id, name, done, action }: { id: string; name: string; done: boolean; action: Action }) {
  return (
    <ActionForm action={action} ariaLabel={`Remove ${name}`}
                confirm={done
                  ? `Remove ${name} from the list? They are onboarded, so their name and email are no longer needed here.`
                  : `Remove ${name}? They are not onboarded yet, so their onboarding task is cancelled too.`}>
      <input type="hidden" name="id" value={id} />
      <SubmitButton variant="ghost">Remove</SubmitButton>
    </ActionForm>
  );
}

export function HiresView({ list, actions, base = HIRES_PATH }: { list: HiresList; actions: HireActions; base?: string }) {
  const waiting = list.rows.filter(r => !isOnboarded(r));
  const onboarded = list.rows.filter(isOnboarded);
  return (
    <Page eyebrow="Onboarding" title="New hires"
          subtitle="Everyone hired, for you to onboard. When a hiring lead sets someone to Accepted, they land here with an onboarding task for you. Open a name to tick off their onboarding steps or fix their details. The applications themselves are deleted when the round closes; only the name, Western email and role stay, until you remove them.">
      <div className="os-stack-lg">
        <div className="os-stats">
          <Stat label="Waiting to be onboarded" value={waiting.length} />
          <Stat label="Onboarded" value={onboarded.length} />
        </div>
        {list.form_url ? (
          <p className="os-note">
            <strong>Onboarding form:</strong> <a href={list.form_url} target="_blank" rel="noopener noreferrer">{list.form_url}</a>
            <br /><span className="os-muted">Send it to each new hire, then tick the steps on their page.</span>
          </p>
        ) : null}
        <Panel title="Hires">
          {list.rows.length === 0 ? <Empty>No one yet. People appear here when they are set to Accepted.</Empty> : (
            <div className="os-table-wrap" tabIndex={0} role="group" aria-label="Hires">
              <table className="os-table">
                <thead><tr>
                  <th scope="col">Name</th><th scope="col">Role</th><th scope="col">Western email</th>
                  <th scope="col">Hired</th><th scope="col">Onboarding</th><th scope="col" aria-label="Remove"></th>
                </tr></thead>
                <tbody>
                  {list.rows.map((r: HireRow) => (
                    <tr key={r.id}>
                      <td><Link href={`${base}/${r.id}`}><strong>{r.name}</strong></Link><br /><small className="os-muted">{HIRE_SOURCES[r.source]}{r.added_by ? `, by ${r.added_by}` : ""}</small></td>
                      <td>{r.role}<br /><small className="os-muted">{r.team}</small></td>
                      <td><a href={`mailto:${r.western_email}`}>{r.western_email}</a></td>
                      <td>{formatDate(r.hired_at)}</td>
                      <td><Link href={`${base}/${r.id}`}><Progress status={r.task_status} done={r.steps_done} /></Link></td>
                      <td><RemoveHire id={r.id} name={r.name} done={isOnboarded(r)} action={actions.remove} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <Panel title="Add someone hired outside WEC OS">
          <AddHire key={list.rows.length} action={actions.add} />
        </Panel>
      </div>
    </Page>
  );
}

function StepRow({ h, step, action }: { h: HireFull; step: HireStep; action: Action }) {
  const at = h[`${step}_at` as const];
  return (
    <li className="os-hire-step">
      <ActionForm action={action} ariaLabel={HIRE_STEPS[step].label}>
        <input type="hidden" name="id" value={h.id} />
        <input type="hidden" name="step" value={step} />
        <input type="hidden" name="done" value={at ? "false" : "true"} />
        <button type="submit" className={`os-hire-tick${at ? " is-on" : ""}`} aria-pressed={!!at}
                aria-label={at ? `Untick: ${HIRE_STEPS[step].label}` : `Tick: ${HIRE_STEPS[step].label}`}>
          {at ? "✓" : ""}
        </button>
      </ActionForm>
      <div>
        <strong>{HIRE_STEPS[step].label}</strong>
        <br /><small className="os-muted">{at ? `Done ${formatDateTime(at)}` : HIRE_STEPS[step].help}</small>
      </div>
    </li>
  );
}

export function HireDetailView({ h, actions, base = HIRES_PATH, taskHref }: {
  h: HireFull; actions: HireActions; base?: string; taskHref?: string | null;
}) {
  const steps = Object.keys(HIRE_STEPS) as HireStep[];
  const done = steps.filter(s => h[`${s}_at` as const]).length;
  const href = taskHref === undefined ? (h.task_id ? `/os/tasks/${h.task_id}` : null) : taskHref;
  return (
    <Page eyebrow="New hire" title={h.name} subtitle={`${h.role}, ${h.team} · hired ${formatDate(h.hired_at)} · ${HIRE_SOURCES[h.source]}${h.added_by ? `, by ${h.added_by}` : ""}`}>
      <div className="os-stack-lg">
        <div className="os-row" style={{ flexWrap: "wrap" }}>
          <Link className="os-btn os-btn-ghost" href={base}>All new hires</Link>
          <a className="os-btn os-btn-ghost" href={`mailto:${h.western_email}`}>Email {h.western_email}</a>
          {href ? <Link className="os-btn os-btn-ghost" href={href}>Open the onboarding task</Link> : null}
          <Progress status={h.task_status} done={done} />
        </div>
        <div className="os-split">
          <Panel title="Onboarding steps">
            <div className="os-stack">
              <p className="os-muted">Tick each one as it happens. All four marks the onboarding task done{h.assignee ? ` (it is ${h.assignee}'s task)` : ""}; unticking one reopens it.{h.task_status && h.task_status !== "done" && h.task_due_at ? ` Due ${formatDate(h.task_due_at)}.` : ""}</p>
              {h.form_url ? <p className="os-note"><strong>Form to send:</strong> <a href={h.form_url} target="_blank" rel="noopener noreferrer">{h.form_url}</a></p> : null}
              <ol className="os-hire-steps">
                {steps.map(s => <StepRow key={s} h={h} step={s} action={actions.step} />)}
              </ol>
              {h.task_status ? <p className="os-muted">Task status: {label(h.task_status)}</p> : null}
            </div>
          </Panel>
          <Panel title="Details">
            <EditHire action={actions.update} h={h} key={h.updated_at} />
          </Panel>
        </div>
        <details className="os-danger-zone">
          <summary>Remove <span className="os-muted">{h.name}</span></summary>
          <div className="os-stack">
            <p>Once they are set up, remove them: WEC keeps their name and email only to onboard them. Removing someone who is not onboarded yet cancels their task.</p>
            <RemoveHire id={h.id} name={h.name} done={h.task_status === "done"} action={actions.remove} />
          </div>
        </details>
      </div>
    </Page>
  );
}
