import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FinanceNumbers, FinanceTabs } from "@/components/os/finance";
import { Empty, Page, Pill, Section } from "@/components/os/ui";
import { can, requireMe } from "@/lib/os/dal";
import { formatDate, formatMoney } from "@/lib/os/format";
import { createClient, rpc } from "@/lib/os/supabase";
import { overviewTotals, requestsHref, type OverviewRow } from "@/lib/os/financeView";

export const metadata: Metadata = { title: "Budgets" };

const SORTS: { key: string; label: string; compare: (a: OverviewRow, b: OverviewRow) => number }[] = [
  { key: "date", label: "By date", compare: () => 0 },
  { key: "name", label: "By name", compare: (a, b) => a.event_name.localeCompare(b.event_name) },
  { key: "spent", label: "Most spent", compare: (a, b) => Number(b.spent) - Number(a.spent) },
  { key: "left", label: "Least left", compare: (a, b) => (a.remaining == null ? 1 : 0) - (b.remaining == null ? 1 : 0) || (a.remaining ?? 0) - (b.remaining ?? 0) },
];

export default async function BudgetPage({ searchParams }: { searchParams: Promise<{ year?: string; sort?: string }> }) {
  const me = await requireMe();
  if (!can(me, "finance.manage")) notFound();
  const { year, sort: sortKey } = await searchParams;
  const supabase = await createClient();
  const { data: years } = await supabase.from("academic_years").select("id, label, is_current").order("starts_on", { ascending: false });
  const list = years ?? [];
  const picked = list.find(y => y.id === year) ?? list.find(y => y.is_current) ?? list[0];
  const sort = SORTS.find(x => x.key === sortKey) ?? SORTS[0];
  const fetched = await rpc<OverviewRow[]>("finance_overview", picked ? { p_year: picked.id } : {});
  const rows = [...fetched].sort(sort.compare);
  const totals = overviewTotals(fetched);
  const link = (yearId: string | undefined, sortBy: string) => `/os/finance/budget?${new URLSearchParams({ ...(yearId ? { year: yearId } : {}), ...(sortBy === "date" ? {} : { sort: sortBy }) })}`;
  const counts = new Map<string, number>();
  if (rows.length) {
    const { data } = await supabase.from("expense_requests").select("event_id").in("event_id", rows.map(r => r.event_id));
    for (const r of data ?? []) counts.set(r.event_id, (counts.get(r.event_id) ?? 0) + 1);
  }

  return (
    <Page className="os-fin" title="Expenses" subtitle="What each event has to spend, and where it stands.">
      <FinanceTabs current="budgets" />
      {list.length > 1 ? (
        <nav className="os-overview-filter" aria-label="School year">
          {list.map(y => <Link key={y.id} href={link(y.id, sort.key)} aria-current={y.id === picked?.id ? "page" : undefined}>{y.label}</Link>)}
        </nav>
      ) : null}
      {rows.length === 0 ? <Empty>No events in {picked?.label ?? "this school year"} yet. An event appears here once it is approved. Set its budget from the event page.</Empty> : (
        <>
          <Section title={`All events${picked ? `, ${picked.label}` : ""}`}>
            <section className="os-panel os-fin-event" aria-label="Totals">
              <FinanceNumbers numbers={totals} />
              <p className="os-muted">Budget and Left count only events that have a budget set.</p>
            </section>
          </Section>
          <Section title="Each event">
            {rows.length > 1 ? (
              <nav className="os-overview-filter" aria-label="Sort events">
                {SORTS.map(x => <Link key={x.key} href={link(picked?.id, x.key)} aria-current={x.key === sort.key ? "page" : undefined}>{x.label}</Link>)}
              </nav>
            ) : null}
            <ul className="os-fin-events">
              {rows.map(r => (
                <li key={r.event_id} className="os-panel os-fin-event">
                  <div className="os-fin-event-head">
                    <Link className="os-fin-title" href={`/os/events/${r.event_id}`}>{r.event_name}</Link>
                    <span className="os-muted">{formatDate(r.starts_at)}</span>
                    <Pill value={r.status} />
                  </div>
                  {r.remaining != null && r.remaining < 0 ? <p className="os-fin-over">Over budget by {formatMoney(-r.remaining)}</p> : null}
                  <FinanceNumbers numbers={r} help={false} />
                  {counts.get(r.event_id) ? <Link className="os-link os-fin-seelink" href={requestsHref({ event: r.event_id })}>See {counts.get(r.event_id)} {counts.get(r.event_id) === 1 ? "expense" : "expenses"}</Link> : <p className="os-muted">No expenses yet</p>}
                </li>
              ))}
            </ul>
          </Section>
        </>
      )}
    </Page>
  );
}
