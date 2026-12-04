import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/os/ActionForm";
import { FinanceNumbers, RequestList, type Numbers, type RequestRow } from "@/components/os/finance";
import { Field, Hidden, Section } from "@/components/os/ui";
import { setEventBudget } from "@/lib/os/actions/finance";
import { can, getDirectory, nameLookup } from "@/lib/os/dal";
import type { Me } from "@/lib/os/types";
import { RpcError, createClient, rpc } from "@/lib/os/supabase";

/** An event's money: everything for its leads and the VP Finance, and only your own requests for anyone else working on it. */
export async function EventFinance({ me, eventId }: { me: Me; eventId: string }) {
  const supabase = await createClient();
  const [numbers, askable, requests, directory] = await Promise.all([
    rpc<Numbers[]>("event_finance", { p_event: eventId }).then(r => r[0] ?? null).catch((e: unknown) => {
      // The database refuses anyone who can't see this event's finance. That is not an error here.
      if (e instanceof RpcError && e.code === "P0404") return null;
      throw e;
    }),
    rpc<{ id: string }[]>("my_expense_events").then(rows => rows.some(e => e.id === eventId)),
    supabase.from("expense_requests").select("id, event_id, requester_id, item, status, estimated_amount, approved_amount, actual_amount, created_at, updated_at").eq("event_id", eventId).order("created_at", { ascending: false }),
    getDirectory(),
  ]);
  const rows: RequestRow[] = requests.data ?? [];
  if (!numbers && !askable && rows.length === 0) return null;
  const personName = nameLookup(directory);
  const request = askable ? <Link className="os-btn os-btn-primary" href={`/os/finance/new?event=${eventId}`}>Request an expense</Link> : null;

  return (
    <div className="os-fin"><Section title="Budget and expenses" id="finance" action={request}>
      {numbers ? <FinanceNumbers numbers={numbers} /> : null}
      <RequestList
        rows={rows} eventName={() => ""} personName={personName} showEvent={false}
        empty={numbers ? "Nobody has asked for money for this event yet. Requests from the event team show up here." : "You have not asked for money for this event yet. Use Request an expense before you buy something for it."}
      />
      {numbers && can(me, "finance.manage") ? (
        <ActionForm keepOnError action={setEventBudget} className="os-fin-budget-form os-panel">
          <h3>Set the budget</h3>
          <Hidden name="event" value={eventId} />
          <div className="os-fin-budget-fields">
            <Field label="Budget" hint="Dollars and cents. Use 0 for no spending."><input name="amount" inputMode="decimal" autoComplete="off" defaultValue={numbers.budget != null ? Number(numbers.budget).toFixed(2) : ""} required /></Field>
            <Field label="Note" hint="Optional."><input name="note" maxLength={1000} /></Field>
          </div>
          <div><SubmitButton variant="ghost">Save budget</SubmitButton></div>
        </ActionForm>
      ) : null}
    </Section></div>
  );
}
