import type { Metadata } from "next";
import Link from "next/link";
import { RequestList, type RequestRow } from "@/components/os/finance";
import { Page, Section } from "@/components/os/ui";
import { can, getDirectory, nameLookup, requireMe } from "@/lib/os/dal";
import { createClient, rpc } from "@/lib/os/supabase";

export const metadata: Metadata = { title: "Expenses" };

const OPEN = ["requested", "approved", "reimbursement_submitted", "reimbursement_returned", "reimbursement_approved"];
const FILTERS: { key: string; label: string; match: (status: string) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "open", label: "Still open", match: s => OPEN.includes(s) },
  { key: "paid", label: "Paid back", match: s => s === "reimbursed" },
  { key: "closed", label: "Turned down or withdrawn", match: s => ["rejected", "withdrawn", "reimbursement_rejected"].includes(s) },
];

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const me = await requireMe();
  const manager = can(me, "finance.manage");
  const { show } = await searchParams;
  const filter = FILTERS.find(f => f.key === show) ?? FILTERS[0];
  const supabase = await createClient();
  const [{ data }, myEvents, directory] = await Promise.all([
    supabase.from("expense_requests").select("id, event_id, requester_id, item, status, estimated_amount, approved_amount, actual_amount, payback_amount, created_at, updated_at").order("created_at", { ascending: false }),
    rpc<{ id: string }[]>("my_expense_events"),
    getDirectory(),
  ]);
  const all: RequestRow[] = data ?? [];
  const eventIds = [...new Set(all.map(r => r.event_id))];
  const { data: events } = eventIds.length ? await supabase.from("events").select("id, name").in("id", eventIds) : { data: [] };
  const eventNames = new Map((events ?? []).map(e => [e.id, e.name]));
  const eventName = (id: string) => eventNames.get(id) ?? "An event";
  const personName = nameLookup(directory);
  const mine = all.filter(r => r.requester_id === me.id);
  const oldestFirst = (rows: RequestRow[]) => [...rows].sort((a, b) => a.updated_at.localeCompare(b.updated_at));
  const toApprove = oldestFirst(all.filter(r => r.status === "requested"));
  const toReview = oldestFirst(all.filter(r => r.status === "reimbursement_submitted"));
  const toPay = oldestFirst(all.filter(r => r.status === "reimbursement_approved"));
  const askFor = myEvents.length ? <Link className="os-btn os-btn-primary" href="/os/finance/new">Request an expense</Link> : null;

  return (
    <Page
      className="os-fin"
      title="Expenses"
      subtitle="Ask for money before you buy, then get paid back with your receipt."
      actions={<>{manager ? <Link className="os-btn os-btn-ghost" href="/os/finance/budget">Budgets</Link> : null}{askFor}</>}
    >
      {manager ? (
        <>
          <Section title={`Waiting for approval (${toApprove.length})`}>
            <RequestList rows={toApprove} eventName={eventName} personName={personName} empty="Nothing is waiting for your approval. New expense requests from event teams show up here." />
          </Section>
          <Section title={`Reimbursements to review (${toReview.length})`}>
            <RequestList rows={toReview} eventName={eventName} personName={personName} empty="No reimbursements are waiting for your review. They show up here once someone buys an approved item and sends the receipt." />
          </Section>
          <Section title={`To pay back (${toPay.length})`}>
            <RequestList rows={toPay} eventName={eventName} personName={personName} empty="Nobody is waiting to be paid back. Approved reimbursements show up here, ready for you to mark as paid." />
          </Section>
          <Section title="All requests">
            <nav className="os-overview-filter" aria-label="Filter requests">
              {FILTERS.map(f => <Link key={f.key} href={f.key === "all" ? "/os/finance" : `/os/finance?show=${f.key}`} aria-current={f.key === filter.key ? "page" : undefined}>{f.label}</Link>)}
            </nav>
            <RequestList rows={all.filter(r => filter.match(r.status))} eventName={eventName} personName={personName} empty="No requests match this filter. Choose All to see every request." />
          </Section>
        </>
      ) : (
        <Section title="Your expense requests">
          <RequestList
            rows={mine} eventName={eventName} personName={personName}
            empty={myEvents.length ? "You have not asked for any money yet. Use Request an expense before you buy something for an event." : "You can ask for money for an event you work on. When you are added to an event that has been approved, you will see Request an expense here."}
          />
        </Section>
      )}
    </Page>
  );
}
