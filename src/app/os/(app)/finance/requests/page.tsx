import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FinanceNumbers, FinanceTabs, RequestList, type Numbers, type RequestRow } from "@/components/os/finance";
import { Page, Section } from "@/components/os/ui";
import { can, getDirectory, nameLookup, requireMe } from "@/lib/os/dal";
import { formatMoney } from "@/lib/os/format";
import { createClient, rpc } from "@/lib/os/supabase";
import { REQUEST_COLUMNS, SHOWS, SORTS, totalOf } from "@/lib/os/financeView";

export const metadata: Metadata = { title: "Expense requests" };

const count = (n: number) => `${n} ${n === 1 ? "request" : "requests"}`;

export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ event?: string; show?: string; sort?: string }> }) {
  const me = await requireMe();
  if (!can(me, "finance.manage")) notFound();
  const params = await searchParams;
  const supabase = await createClient();
  const [{ data }, directory] = await Promise.all([
    supabase.from("expense_requests").select(REQUEST_COLUMNS).order("created_at", { ascending: false }),
    getDirectory(),
  ]);
  const all: RequestRow[] = data ?? [];
  const eventIds = [...new Set(all.map(r => r.event_id))];
  const { data: events } = eventIds.length ? await supabase.from("events").select("id, name").in("id", eventIds) : { data: [] };
  const eventList = [...(events ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const eventNames = new Map(eventList.map(e => [e.id, e.name]));
  const eventName = (id: string) => eventNames.get(id) ?? "An event";
  const personName = nameLookup(directory);

  const event = typeof params.event === "string" && eventNames.has(params.event) ? params.event : "";
  const show = SHOWS.find(s => s.key === params.show) ?? SHOWS[0];
  const sort = SORTS.find(s => s.key === params.sort) ?? SORTS[0];
  const filtered = !!event || show.key !== "all" || sort.key !== SORTS[0].key;

  const rows = all.filter(r => (!event || r.event_id === event) && show.match(r)).sort((a, b) => sort.compare(a, b, eventName));
  const numbers = event ? (await rpc<Numbers[]>("event_finance", { p_event: event }))[0] ?? null : null;
  const grouped = new Map<string, RequestRow[]>();
  if (sort.key === "event") for (const r of rows) grouped.set(r.event_id, [...(grouped.get(r.event_id) ?? []), r]);
  const groups = [...grouped];
  const list = (items: RequestRow[]) => <RequestList rows={items} eventName={eventName} personName={personName} empty="" showEvent={sort.key !== "event"} />;

  return (
    <Page className="os-fin" title="Expenses" subtitle="Every request, for any event.">
      <FinanceTabs current="requests" />
      <form method="get" action="/os/finance/requests" className="os-panel os-fin-filter" aria-label="Filter requests">
        <label className="os-field"><span>Event</span>
          <select name="event" defaultValue={event}>
            <option value="">All events</option>
            {eventList.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </label>
        <label className="os-field"><span>Status</span>
          <select name="show" defaultValue={show.key}>{SHOWS.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
        </label>
        <label className="os-field"><span>Sort</span>
          <select name="sort" defaultValue={sort.key}>{SORTS.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
        </label>
        <div className="os-fin-filter-actions">
          <button type="submit" className="os-btn os-btn-primary">Show</button>
          {filtered ? <Link className="os-btn os-btn-ghost" href="/os/finance/requests">Clear</Link> : null}
        </div>
      </form>
      {event && numbers ? (
        <Section title={eventName(event)} action={<Link className="os-link os-fin-seelink" href={`/os/events/${event}`}>Open the event page</Link>}>
          <FinanceNumbers numbers={numbers} help={false} />
        </Section>
      ) : null}
      {rows.length === 0 ? (
        <p className="os-empty">No requests match. <Link className="os-link" href="/os/finance/requests">Clear the filters to see every request.</Link></p>
      ) : (
        <>
          <p className="os-fin-result" role="status">{count(rows.length)}, {formatMoney(totalOf(rows))} in total</p>
          {sort.key === "event" ? groups.map(([id, items]) => (
            <Section key={id} title={`${eventName(id)} (${count(items.length)}, ${formatMoney(totalOf(items))})`}>{list(items)}</Section>
          )) : list(rows)}
        </>
      )}
    </Page>
  );
}
