import type { Metadata } from "next";
import Link from "next/link";
import { BudgetLine, FinanceNumbers, FinanceTabs, RequestList, type RequestRow } from "@/components/os/finance";
import { Empty, Page, Section } from "@/components/os/ui";
import { can, getDirectory, nameLookup, requireMe } from "@/lib/os/dal";
import { formatMoney } from "@/lib/os/format";
import { createClient, rpc } from "@/lib/os/supabase";
import { countNoReceipt, owed, overviewTotals, REQUEST_COLUMNS, requestsHref, unpaidRows, type OverviewRow } from "@/lib/os/financeView";

export const metadata: Metadata = { title: "Expenses" };

export default async function FinancePage() {
  const me = await requireMe();
  const manager = can(me, "finance.manage");
  const supabase = await createClient();
  const [{ data }, myEvents, directory, years, overview] = await Promise.all([
    supabase.from("expense_requests").select(REQUEST_COLUMNS).order("created_at", { ascending: false }),
    rpc<{ id: string }[]>("my_expense_events"),
    getDirectory(),
    manager ? supabase.from("academic_years").select("id, label").eq("is_current", true).maybeSingle() : Promise.resolve({ data: null }),
    manager ? rpc<OverviewRow[]>("finance_overview", {}) : Promise.resolve([] as OverviewRow[]),
  ]);
  const all: RequestRow[] = data ?? [];
  const eventIds = [...new Set(all.map(r => r.event_id))];
  const { data: events } = eventIds.length ? await supabase.from("events").select("id, name").in("id", eventIds) : { data: [] };
  const eventNames = new Map((events ?? []).map(e => [e.id, e.name]));
  const eventName = (id: string) => eventNames.get(id) ?? "An event";
  const personName = nameLookup(directory);
  const askFor = myEvents.length ? <Link className="os-btn os-btn-primary" href="/os/finance/new">Request an expense</Link> : null;

  if (!manager) {
    const mine = all.filter(r => r.requester_id === me.id);
    return (
      <Page className="os-fin" title="Expenses" subtitle="Ask for money before you buy, then get paid back with your receipt." actions={askFor}>
        <Section title="Your expense requests">
          <RequestList
            rows={mine} eventName={eventName} personName={personName}
            empty={myEvents.length ? "You have not asked for any money yet. Use Request an expense before you buy something for an event." : "You can ask for money for an event you work on. When you are added to an event that has been approved, you will see Request an expense here."}
          />
        </Section>
      </Page>
    );
  }

  const oldestFirst = (rows: RequestRow[]) => [...rows].sort((a, b) => a.updated_at.localeCompare(b.updated_at));
  const toApprove = oldestFirst(all.filter(r => r.status === "requested"));
  const toReview = oldestFirst(all.filter(r => r.status === "reimbursement_submitted"));
  const toPay = oldestFirst(all.filter(r => r.status === "reimbursement_approved"));
  const unpaid = unpaidRows(all);
  // The Requests page only filters by an event that has a request, so an event without one is not a link.
  const withRequests = new Set(all.map(r => r.event_id));
  const over = overview.filter(r => r.remaining != null && r.remaining < 0);
  const tile = (label: string, count: number, detail: string | null, href: string) => (
    <li><Link className="os-fin-tile" href={href}><span>{label}</span><strong>{count}</strong>{detail ? <small>{detail}</small> : null}</Link></li>
  );

  return (
    <Page className="os-fin" title="Expenses" subtitle="What needs you, and how the year is going." actions={askFor}>
      <FinanceTabs current="overview" />
      <Section title="Outstanding">
        <ul className="os-fin-outstanding">
          {tile("Waiting for approval", toApprove.length, `${formatMoney(toApprove.reduce((n, r) => n + Number(r.estimated_amount), 0))} asked for`, requestsHref({ show: "requested" }))}
          {tile("Approved, not paid back yet", unpaid.length, `${formatMoney(unpaid.reduce((n, r) => n + owed(r), 0))} to pay back`, requestsHref({ show: "unpaid" }))}
          {tile("Receipts missing", countNoReceipt(all), "on reimbursements not paid back yet", requestsHref({ show: "noreceipt" }))}
        </ul>
      </Section>
      <section className="os-fin-queues" aria-labelledby="fin-waiting">
        <h2 id="fin-waiting" className="os-fin-parent">Waiting on you</h2>
        <Section title={`Waiting for approval (${toApprove.length})`}>
          <RequestList rows={toApprove} eventName={eventName} personName={personName} empty="Nothing is waiting for your approval. New expense requests from event teams show up here." />
        </Section>
        <Section title={`Reimbursements to review (${toReview.length})`}>
          <RequestList rows={toReview} eventName={eventName} personName={personName} empty="No reimbursements are waiting for your review. They show up here once someone buys an approved item and sends the receipt." />
        </Section>
        <Section title={`To pay back (${toPay.length})`}>
          <RequestList rows={toPay} eventName={eventName} personName={personName} empty="Nobody is waiting to be paid back. Approved reimbursements show up here, ready for you to mark as paid." />
        </Section>
      </section>
      <Section title={`How finance is doing${years.data ? `, ${years.data.label}` : ""}`}>
        {overview.length === 0 ? <Empty>No events in this school year yet. An event appears here once it is approved.</Empty> : (
          <>
            <section className="os-panel os-fin-event" aria-label="Totals">
              <FinanceNumbers numbers={overviewTotals(overview)} />
              <p className="os-muted">Budget and Left count only events that have a budget set.</p>
            </section>
            <h3 className="os-fin-sub">Over budget ({over.length})</h3>
            {over.length === 0 ? <p className="os-muted">No event is over budget.</p> : (
              <ul className="os-fin-list">
                {over.map(r => (
                  <li key={r.event_id} className="os-fin-row">
                    <div className="os-fin-main">{withRequests.has(r.event_id) ? <Link href={requestsHref({ event: r.event_id })} className="os-fin-title">{r.event_name}</Link> : <span className="os-fin-title">{r.event_name}</span>}</div>
                    <p className="os-fin-over">Over budget by {formatMoney(-(r.remaining as number))}</p>
                  </li>
                ))}
              </ul>
            )}
            <h3 className="os-fin-sub">Budget and spending by event</h3>
            <ul className="os-fin-list">
              {overview.map(r => (
                <li key={r.event_id} className="os-fin-row os-fin-eventrow">
                  {withRequests.has(r.event_id) ? <Link href={requestsHref({ event: r.event_id })} className="os-fin-title">{r.event_name}</Link> : <span className="os-fin-title">{r.event_name}</span>}
                  <BudgetLine spent={Number(r.spent)} budget={r.budget == null ? null : Number(r.budget)} remaining={r.remaining == null ? null : Number(r.remaining)} />
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>
    </Page>
  );
}
