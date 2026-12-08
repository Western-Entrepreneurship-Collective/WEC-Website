import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/os/ActionForm";
import "@/styles/os-finance.css";
import { type Numbers } from "@/components/os/finance";
import { PaidField } from "@/components/os/PaidField";
import { Upload } from "@/components/os/Upload";
import { Field, Hidden, Panel, Pill } from "@/components/os/ui";
import {
  decideExpenseRequest, decideReimbursement, markReimbursed, removeExpenseReceipt, saveExpenseRequest, submitReimbursement, withdrawExpenseRequest,
} from "@/lib/os/actions/finance";
import { can, getDirectory, nameLookup, requireMe } from "@/lib/os/dal";
import { expenseLabel, formatDate, formatDateTime, formatMoney, label, todayToronto, torontoDateKey } from "@/lib/os/format";
import { createClient, rpc } from "@/lib/os/supabase";

export const metadata: Metadata = { title: "Expense request" };

const STEP: Record<string, string> = {
  requested: "Asked for", edited: "Changed", approved: "Approved", rejected: "Rejected", withdrawn: "Withdrawn",
  reimbursement_submitted: "Reimbursement sent", reimbursement_approved: "Reimbursement approved", reimbursement_returned: "Sent back",
  reimbursement_rejected: "Reimbursement rejected", reimbursed: "Paid back",
};
// Finance steps that, taken by the person who asked, are their own request (on the record, and the President is told).
const DECISIONS = new Set(["approved", "rejected", "reimbursement_approved", "reimbursement_returned", "reimbursement_rejected", "reimbursed"]);

const WAITING: Record<string, string> = {
  requested: "Waiting for the VP Finance to decide.",
  reimbursement_submitted: "Sent. Waiting for the VP Finance to review it.",
  reimbursement_approved: "Approved. Waiting to be paid back.",
  reimbursed: "You have been paid back.",
  rejected: "This request was rejected. The reason is under What happened.",
  reimbursement_rejected: "This reimbursement was rejected. The reason is under What happened.",
  withdrawn: "You withdrew this request.",
};

export default async function ExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireMe();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: r } = await supabase.from("expense_requests").select("*").eq("id", id).maybeSingle();
  if (!r) notFound();
  const [{ data: event }, { data: history }, { data: files }, directory] = await Promise.all([
    supabase.from("events").select("id, name").eq("id", r.event_id).maybeSingle(),
    supabase.from("expense_history").select("*").eq("request_id", id).order("created_at"),
    supabase.from("attachments").select("id, file_name, size_bytes").eq("entity_type", "expense").eq("entity_id", id).not("confirmed_at", "is", null).order("created_at"),
    getDirectory(),
  ]);
  const nameOf = nameLookup(directory);
  const manager = can(me, "finance.manage");
  const mine = r.requester_id === me.id;
  const receipts = files ?? [];
  const log = history ?? [];
  const lastReturn = [...log].reverse().find(h => h.action === "reimbursement_returned");
  const today = todayToronto();
  const approvedOn = r.decided_at ? torontoDateKey(new Date(r.decided_at)) : null;
  const boughtEarly = Boolean(r.purchased_on && approvedOn && r.purchased_on < approvedOn);
  const over = r.actual_amount != null && r.approved_amount != null ? Math.round((r.actual_amount - r.approved_amount) * 100) / 100 : 0;
  const owed = r.payback_amount;
  const cents = (n: number) => Math.round(n * 100) / 100;
  const asked = Number(r.estimated_amount);
  const budget = manager && r.status === "requested"
    ? await rpc<Numbers[]>("event_finance", { p_event: r.event_id }).then(rows => rows[0] ?? null).catch(() => null)
    : null;
  const overBudget = budget && budget.budget != null && budget.remaining != null && asked > budget.remaining ? cents(asked - budget.remaining) : 0;
  const reviewing = manager && r.status === "reimbursement_submitted";
  const reasonShown = Boolean(r.receipt_missing_reason) && !reviewing;
  const preparing = mine && ["approved", "reimbursement_returned"].includes(r.status);
  const hidden = <><Hidden name="id" value={id} /><Hidden name="expected" value={r.updated_at} /></>;

  return (
    <div className="os-page os-fin os-fin-page">
      <nav className="os-crumbs" aria-label="You are here"><Link href="/os/finance">Expenses</Link></nav>
      <header className="os-fin-head">
        <h1>{r.item}</h1>
        <div className="os-row os-wrap"><Pill value={r.status} text={expenseLabel(r.status)} /><span className="os-muted">{event ? <Link className="os-link" href={`/os/events/${event.id}`}>{event.name}</Link> : "An event"}</span></div>
      </header>

      <div className="os-split">
        <div className="os-stack-lg">
          {r.status === "requested" && manager ? (
            <Panel title="Your decision">
              {budget && budget.budget == null ? <p className="os-alert os-fin-flag" data-testid="budget-warning"><strong>This event has no budget set.</strong> Nothing can be checked against a budget. You can still approve this request. Set the budget from the event page.</p> : null}
              {overBudget > 0 && budget?.budget != null ? <p className="os-alert os-fin-flag" data-testid="budget-warning"><strong>Approving {formatMoney(asked)} takes this event {formatMoney(overBudget)} over its budget of {formatMoney(budget.budget)}.</strong> This uses the amount they asked for, so it changes if you approve a different amount. You can still approve it.</p> : null}
              <ActionForm keepOnError action={decideExpenseRequest} className="os-stack">
                {hidden}
                <Field label="Amount to approve" hint={`They asked for ${formatMoney(r.estimated_amount)}. You can approve less.`}>
                  <input name="amount" inputMode="decimal" autoComplete="off" defaultValue={Number(r.estimated_amount).toFixed(2)} required />
                </Field>
                <Field label="Note" hint="Optional when you approve. Required when you reject."><textarea name="note" rows={2} maxLength={2000} /></Field>
                <div className="os-row os-wrap">
                  <SubmitButton name="decision" value="approved">Approve request</SubmitButton>
                  <SubmitButton name="decision" value="rejected" variant="danger" skipValidation>Reject request</SubmitButton>
                </div>
              </ActionForm>
            </Panel>
          ) : null}

          {reviewing ? (
            <Panel title="Review the reimbursement">
              <dl className="os-fin-compare">
                <div><dt>Approved</dt><dd>{formatMoney(r.approved_amount)}</dd></div>
                <div><dt>Actually paid</dt><dd>{formatMoney(r.actual_amount)}</dd></div>
                <div><dt>Will be paid back</dt><dd>{formatMoney(owed)}</dd></div>
              </dl>
              {over > 0 ? <p className="os-alert os-fin-flag"><strong>{formatMoney(over)} over what was approved.</strong> Approving this pays back only the approved {formatMoney(r.approved_amount)}. The extra {formatMoney(over)} is not paid back.</p> : null}
              {boughtEarly ? <p className="os-alert os-fin-flag"><strong>Bought before it was approved.</strong> The purchase is dated {formatDate(r.purchased_on)} and the approval was {formatDate(r.decided_at)}.</p> : null}
              {receipts.length === 0 ? <p className="os-note">No receipt. {r.receipt_missing_reason ? <>Their reason: {r.receipt_missing_reason}</> : "No reason was given."}</p> : null}
              <ActionForm keepOnError action={decideReimbursement} className="os-stack">
                {hidden}
                <Field label="Note" hint="Optional when you approve. Required when you send back or reject."><textarea name="note" rows={2} maxLength={2000} /></Field>
                <div className="os-row os-wrap">
                  <SubmitButton name="decision" value="approved">Approve reimbursement</SubmitButton>
                  <SubmitButton name="decision" value="returned" variant="ghost">Send back</SubmitButton>
                  <SubmitButton name="decision" value="rejected" variant="danger">Reject reimbursement</SubmitButton>
                </div>
              </ActionForm>
            </Panel>
          ) : null}

          {r.status === "reimbursement_approved" && manager ? (
            <Panel title="Pay it back">
              <p>Send {formatMoney(owed)} to {nameOf(r.requester_id)}, then mark it here.</p>
              {over > 0 ? <p className="os-muted">They paid {formatMoney(r.actual_amount)}, but only {formatMoney(r.approved_amount)} was approved.</p> : null}
              <ActionForm keepOnError action={markReimbursed} className="os-stack">
                {hidden}
                <Field label="Note" hint="Optional. For example, how it was sent."><textarea name="note" rows={2} maxLength={2000} /></Field>
                <div><SubmitButton>Mark paid back</SubmitButton></div>
              </ActionForm>
            </Panel>
          ) : null}

          {preparing ? (
            <>
              {r.status === "reimbursement_returned" && lastReturn ? <p className="os-alert"><strong>Sent back by {nameOf(lastReturn.actor_id)}.</strong> {lastReturn.note}</p> : null}
              <Panel title="Receipts" id="receipts">
                {receipts.length ? (
                  <ul className="os-fin-files">
                    {receipts.map(f => (
                      <li key={f.id}>
                        <a className="os-link" href={`/os/attachments/${f.id}`}>{f.file_name}</a>
                        <ActionForm action={removeExpenseReceipt} confirm={`Remove ${f.file_name}?`}>
                          <Hidden name="attachment" value={f.id} />
                          <SubmitButton variant="ghost">Remove<span className="sr-only"> {f.file_name}</span></SubmitButton>
                        </ActionForm>
                      </li>
                    ))}
                  </ul>
                ) : <p className="os-muted">No receipt added yet. Add a photo or PDF of it below, or say why you don&apos;t have one in the form under it.</p>}
                <Upload type="expense" entity={id} label="Add a receipt" multiple />
              </Panel>
              <Panel title={r.status === "approved" ? "Ask to be paid back" : "Send it again"}>
                <p className="os-muted">Buy it first, then say what you paid. Add the receipt above, or say why you don&apos;t have one.</p>
                <ActionForm keepOnError action={submitReimbursement} className="os-stack os-fin-form">
                  {hidden}
                  <PaidField approved={Number(r.approved_amount)} defaultValue={r.actual_amount != null ? Number(r.actual_amount).toFixed(2) : ""} />
                  <Field label="Purchase date"><input name="purchased_on" type="date" max={today} defaultValue={r.purchased_on ?? today} required /></Field>
                  <Field label="If you don't have a receipt, say why"><textarea name="no_receipt_reason" rows={2} maxLength={1000} defaultValue={r.receipt_missing_reason ?? ""} /></Field>
                  <div><SubmitButton>{r.status === "approved" ? "Send for reimbursement" : "Send reimbursement again"}</SubmitButton></div>
                </ActionForm>
              </Panel>
            </>
          ) : receipts.length || reasonShown ? (
            <Panel title="Receipts">
              {receipts.length ? <ul className="os-fin-files">{receipts.map(f => <li key={f.id}><a className="os-link" href={`/os/attachments/${f.id}`}>{f.file_name}</a><span className="os-muted">{Math.ceil(f.size_bytes / 1024)} KB</span></li>)}</ul> : null}
              {reasonShown ? <p>No receipt. Reason: {r.receipt_missing_reason}</p> : null}
            </Panel>
          ) : null}

          {mine && r.status === "requested" ? (
            <Panel title="Change this request">
              <ActionForm keepOnError action={saveExpenseRequest} className="os-stack os-fin-form">
                {hidden}<Hidden name="event" value={r.event_id} />
                <Field label="What are you buying?"><input name="item" maxLength={160} defaultValue={r.item} required /></Field>
                <Field label="Estimate" hint="Dollars and cents, like 45.00."><input name="amount" inputMode="decimal" autoComplete="off" defaultValue={Number(r.estimated_amount).toFixed(2)} required /></Field>
                <Field label="Why is it needed?"><textarea name="reason" rows={3} maxLength={2000} defaultValue={r.reason} /></Field>
                <div><SubmitButton variant="ghost">Save changes</SubmitButton></div>
              </ActionForm>
            </Panel>
          ) : null}

          {mine && ["requested", "approved"].includes(r.status) ? (
            <Panel title="Withdraw">
              <p className="os-muted">Withdraw this request if you no longer need the money. It can&apos;t be reopened.</p>
              <ActionForm action={withdrawExpenseRequest} confirm="Withdraw this request? It will be closed and can't be reopened.">
                {hidden}
                <SubmitButton variant="danger">Withdraw request</SubmitButton>
              </ActionForm>
            </Panel>
          ) : null}

          {mine && over > 0 && !preparing && r.status !== "reimbursement_rejected" ? (
            <p className="os-note" data-testid="payback-note">
              You paid {formatMoney(r.actual_amount)} and {formatMoney(r.approved_amount)} was approved, so {r.status === "reimbursed" ? `you were paid back ${formatMoney(owed)}` : `${formatMoney(owed)} is what you get back`}.
            </p>
          ) : null}
          {mine && WAITING[r.status] && !(manager && ["requested", "reimbursement_submitted", "reimbursement_approved"].includes(r.status)) ? <p className="os-note">{WAITING[r.status]}</p> : null}
          {manager && r.status === "approved" && !mine ? <p className="os-note">Approved. Waiting for {nameOf(r.requester_id)} to buy it and send the receipt.</p> : null}
          {manager && r.status === "reimbursement_returned" && !mine ? <p className="os-note">Sent back. Waiting for {nameOf(r.requester_id)} to send it again.</p> : null}
        </div>

        <div className="os-stack-lg">
          <Panel title="Details">
            <dl className="os-dl">
              <div><dt>Asked by</dt><dd>{nameOf(r.requester_id)}</dd></div>
              <div><dt>Asked on</dt><dd>{formatDate(r.created_at)}</dd></div>
              <div><dt>Estimate</dt><dd>{formatMoney(r.estimated_amount)}</dd></div>
              {r.approved_amount != null ? <div><dt>Approved</dt><dd>{formatMoney(r.approved_amount)}</dd></div> : null}
              {r.actual_amount != null ? <div><dt>Paid</dt><dd>{formatMoney(r.actual_amount)}</dd></div> : null}
              {owed != null && !["reimbursement_rejected", "reimbursement_returned"].includes(r.status) ? <div><dt>{r.status === "reimbursed" ? "Paid back" : r.status === "reimbursement_approved" ? "To be paid back" : "Paid back if approved"}</dt><dd>{formatMoney(owed)}</dd></div> : null}
              {r.purchased_on ? <div><dt>Bought on</dt><dd>{formatDate(r.purchased_on)}</dd></div> : null}
              <div><dt>Why</dt><dd>{r.reason || "Not given"}</dd></div>
            </dl>
          </Panel>
          <Panel title="What happened">
            <ul className="os-timeline">
              {log.map(h => (
                <li key={h.id}>
                  <span className="os-muted">{formatDateTime(h.created_at)}</span>
                  {STEP[h.action] ?? label(h.action)} by {nameOf(h.actor_id)}{DECISIONS.has(h.action) && h.actor_id === r.requester_id ? " (own request)" : ""}{h.amount != null ? `, ${formatMoney(h.amount)}` : ""}
                  {h.note ? <p className="os-pre">{h.note}</p> : null}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
