import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FinanceNumbers } from "@/components/os/finance";
import { Empty, Page, Pill, Section } from "@/components/os/ui";
import { can, requireMe } from "@/lib/os/dal";
import { formatDate } from "@/lib/os/format";
import { createClient, rpc } from "@/lib/os/supabase";

export const metadata: Metadata = { title: "Budgets" };

type Row = {
  event_id: string; event_name: string; starts_at: string; status: string;
  budget: number | null; estimated_budget: number | null; pending: number; approved: number; spent: number; paid_back: number; remaining: number | null;
};

const sum = (rows: Row[], pick: (r: Row) => number | null) => rows.reduce((n, r) => n + (pick(r) ?? 0), 0);

export default async function BudgetPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const me = await requireMe();
  if (!can(me, "finance.manage")) notFound();
  const { year } = await searchParams;
  const supabase = await createClient();
  const { data: years } = await supabase.from("academic_years").select("id, label, is_current").order("starts_on", { ascending: false });
  const list = years ?? [];
  const picked = list.find(y => y.id === year) ?? list.find(y => y.is_current) ?? list[0];
  const rows = await rpc<Row[]>("finance_overview", picked ? { p_year: picked.id } : {});
  const budgeted = rows.filter(r => r.budget != null);
  const totals = {
    budget: budgeted.length ? sum(budgeted, r => r.budget) : null,
    estimated_budget: null,
    pending: sum(rows, r => r.pending), approved: sum(rows, r => r.approved), spent: sum(rows, r => r.spent), paid_back: sum(rows, r => r.paid_back),
    remaining: budgeted.length ? sum(budgeted, r => r.remaining) : null,
  };

  return (
    <Page className="os-fin" title="Budgets" eyebrow="Expenses" subtitle="What each event has to spend, and where it stands." actions={<Link className="os-btn os-btn-ghost" href="/os/finance">Back to requests</Link>}>
      {list.length > 1 ? (
        <nav className="os-overview-filter" aria-label="School year">
          {list.map(y => <Link key={y.id} href={`/os/finance/budget?year=${y.id}`} aria-current={y.id === picked?.id ? "page" : undefined}>{y.label}</Link>)}
        </nav>
      ) : null}
      {rows.length === 0 ? <Empty>No events in {picked?.label ?? "this school year"} yet. Each event appears here once it is created, and you set its budget from the event page.</Empty> : (
        <>
          <Section title={`All events${picked ? `, ${picked.label}` : ""}`}>
            <section className="os-panel os-fin-event" aria-label="Totals">
              <FinanceNumbers numbers={totals} />
              <p className="os-muted">Budget and Left count only events that have a budget set.</p>
            </section>
          </Section>
          <Section title="Each event">
            <ul className="os-fin-events">
              {rows.map(r => (
                <li key={r.event_id} className="os-panel os-fin-event">
                  <div className="os-fin-event-head">
                    <Link className="os-fin-title" href={`/os/events/${r.event_id}`}>{r.event_name}</Link>
                    <span className="os-muted">{formatDate(r.starts_at)}</span>
                    <Pill value={r.status} />
                  </div>
                  <FinanceNumbers numbers={r} help={false} />
                </li>
              ))}
            </ul>
          </Section>
        </>
      )}
    </Page>
  );
}
