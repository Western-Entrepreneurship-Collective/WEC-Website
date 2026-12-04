import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/os/ActionForm";
import "@/styles/os-finance.css";
import { Field, Page, Panel } from "@/components/os/ui";
import { saveExpenseRequest } from "@/lib/os/actions/finance";
import { requireMe } from "@/lib/os/dal";
import { formatDate } from "@/lib/os/format";
import { rpc } from "@/lib/os/supabase";

export const metadata: Metadata = { title: "Request an expense" };

export default async function NewExpensePage({ searchParams }: { searchParams: Promise<{ event?: string }> }) {
  await requireMe();
  const { event } = await searchParams;
  const events = await rpc<{ id: string; name: string; starts_at: string }[]>("my_expense_events");
  return (
    <Page className="os-fin" title="Request an expense" subtitle="Get approval before you buy. WEC pays you back after, once you send the receipt." eyebrow="Expenses">
      {events.length === 0 ? (
        <Panel>
          <p>You are not on an event that can take expense requests yet. Requests open once an event is approved, for the people working on it.</p>
          <div><Link className="os-btn os-btn-ghost" href="/os/finance">Back to Expenses</Link></div>
        </Panel>
      ) : (
        <Panel>
          <ActionForm keepOnError action={saveExpenseRequest} className="os-stack os-fin-form">
            <Field label="Event">
              <select name="event" defaultValue={events.some(e => e.id === event) ? event : events[0].id} required>
                {events.map(e => <option key={e.id} value={e.id}>{e.name} ({formatDate(e.starts_at)})</option>)}
              </select>
            </Field>
            <Field label="What are you buying?"><input name="item" maxLength={160} required /></Field>
            <Field label="Estimate" hint="Dollars and cents, like 45.00."><input name="amount" inputMode="decimal" autoComplete="off" required /></Field>
            <Field label="Why is it needed?" hint="Optional. It helps the VP Finance decide."><textarea name="reason" rows={3} maxLength={2000} /></Field>
            <div className="os-row os-wrap"><SubmitButton>Send request</SubmitButton><Link className="os-btn os-btn-ghost" href="/os/finance">Cancel</Link></div>
          </ActionForm>
        </Panel>
      )}
    </Page>
  );
}
