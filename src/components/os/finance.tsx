import Link from "next/link";
import { Empty, Meter, Pill, Tabs } from "@/components/os/ui";
import { expenseLabel, formatDate, formatMoney } from "@/lib/os/format";
import "@/styles/os-finance.css";

export type Numbers = { budget: number | null; estimated_budget: number | null; pending: number; approved: number; spent: number; paid_back: number; remaining: number | null };

export type RequestRow = {
  id: string; event_id: string; requester_id: string; item: string; status: string; estimated_amount: number; approved_amount: number | null;
  actual_amount: number | null; payback_amount: number | null; receipt_missing_reason?: string | null; created_at: string; updated_at: string;
};

const money = (v: number | null) => formatMoney(v);

/** The one number that says where a request stands, with the words for it. */
export function amountOf(r: Pick<RequestRow, "status" | "estimated_amount" | "approved_amount" | "actual_amount" | "payback_amount">) {
  if (r.status === "reimbursed") return { name: "Paid back", value: r.payback_amount };
  if (r.status === "reimbursement_rejected") return { name: "Claimed", value: r.actual_amount ?? r.estimated_amount };
  if (r.payback_amount != null) return { name: "Spent", value: r.payback_amount };
  if (r.approved_amount != null && !["rejected", "withdrawn"].includes(r.status)) return { name: "Approved", value: r.approved_amount };
  return { name: "Estimate", value: r.estimated_amount };
}

/** What an event has, in the words a student exec uses. "Left" ignores requests still waiting. */
export function FinanceNumbers({ numbers, help = true }: { numbers: Numbers; help?: boolean }) {
  const hasBudget = numbers.budget != null;
  return (
    <div className="os-fin-numbers">
      <dl className="os-fin-tiles">
        <div className={hasBudget ? undefined : "is-empty"}><dt>Budget</dt><dd>{hasBudget ? money(numbers.budget) : "No budget set"}</dd></div>
        <div><dt>Waiting for approval</dt><dd>{money(numbers.pending)}</dd></div>
        <div><dt>Approved</dt><dd>{money(numbers.approved)}</dd></div>
        <div><dt>Spent</dt><dd>{money(numbers.spent)}</dd></div>
        <div><dt>Paid back</dt><dd>{money(numbers.paid_back)}</dd></div>
        <div className={hasBudget ? undefined : "is-empty"}><dt>Left</dt><dd>{numbers.remaining != null ? money(numbers.remaining) : "Needs a budget"}</dd></div>
      </dl>
      {numbers.estimated_budget != null ? <p className="os-muted">Estimate from the event form: {money(numbers.estimated_budget)}</p> : null}
      {help ? <p className="os-muted os-fin-help">Approved includes what was later spent, and spent includes what was paid back. The club pays back what was paid, up to the approved amount, so spent and paid back never count more than that. Left is the budget minus approved or spent money. Requests still waiting are not counted.</p> : null}
    </div>
  );
}

/** A card per request on every screen size: nothing here scrolls sideways. */
export function RequestList({ rows, eventName, personName, empty, showEvent = true }: {
  rows: RequestRow[]; eventName: (id: string) => string; personName: (id: string) => string; empty: string; showEvent?: boolean;
}) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <ul className="os-fin-list">
      {rows.map(r => {
        const amount = amountOf(r);
        return (
          <li key={r.id} className="os-fin-row">
            <div className="os-fin-main">
              <Link href={`/os/finance/${r.id}`} className="os-fin-title">{r.item}</Link>
              <p className="os-muted">{[showEvent ? eventName(r.event_id) : null, personName(r.requester_id), formatDate(r.created_at)].filter(Boolean).join(" · ")}</p>
            </div>
            <div className="os-fin-side">
              <span className="os-fin-amount"><small>{amount.name}</small><strong>{money(amount.value)}</strong></span>
              <Pill value={r.status} text={expenseLabel(r.status)} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** The VP Finance's three screens. Anyone else never sees these tabs. */
export const FinanceTabs = ({ current }: { current: "overview" | "requests" | "budgets" }) => (
  <Tabs current={current} items={[
    { key: "overview", href: "/os/finance", label: "Overview" },
    { key: "requests", href: "/os/finance/requests", label: "Requests" },
    { key: "budgets", href: "/os/finance/budget", label: "Budgets" },
  ]} />
);

/** Spending against the budget, in words as well as a bar, so it does not rely on colour. The bar is the budget minus Left, the same money "over budget" counts. */
export function BudgetLine({ spent, budget, remaining }: { spent: number; budget: number | null; remaining: number | null }) {
  if (budget == null || remaining == null) return <p className="os-muted">No budget set</p>;
  const over = remaining < 0;
  const used = budget - remaining;
  const share = budget > 0 ? (used / budget) * 100 : used > 0 ? 100 : 0;
  return (
    <div className="os-fin-budgetline">
      <p>{money(spent)} spent of {money(budget)}{over ? null : <span className="os-muted">, {money(remaining)} left</span>}</p>
      <Meter value={over ? 100 : share} tone={over ? "bad" : undefined} />
      {over ? <p className="os-fin-over">Over budget by {money(-remaining)}</p> : null}
    </div>
  );
}
