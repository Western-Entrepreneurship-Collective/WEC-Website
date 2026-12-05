import type { Numbers, RequestRow } from "@/components/os/finance";
import { amountOf } from "@/components/os/finance";

export type OverviewRow = Numbers & { event_id: string; event_name: string; starts_at: string; status: string };

const sum = (rows: OverviewRow[], pick: (r: OverviewRow) => number | null) => rows.reduce((n, r) => n + (pick(r) ?? 0), 0);

/** Budget and Left count only events that have a budget; the rest count every event. */
export function overviewTotals(rows: OverviewRow[]): Numbers {
  const budgeted = rows.filter(r => r.budget != null);
  return {
    budget: budgeted.length ? sum(budgeted, r => r.budget) : null,
    estimated_budget: null,
    pending: sum(rows, r => r.pending), approved: sum(rows, r => r.approved), spent: sum(rows, r => r.spent), paid_back: sum(rows, r => r.paid_back),
    remaining: budgeted.length ? sum(budgeted, r => r.remaining) : null,
  };
}

export const REQUEST_COLUMNS = "id, event_id, requester_id, item, status, estimated_amount, approved_amount, actual_amount, payback_amount, receipt_missing_reason, created_at, updated_at";

const UNPAID = ["approved", "reimbursement_submitted", "reimbursement_returned", "reimbursement_approved"];
const CLOSED = ["rejected", "withdrawn", "reimbursement_rejected"];
const noReceipt = (r: RequestRow) => ["reimbursement_submitted", "reimbursement_approved"].includes(r.status) && r.receipt_missing_reason != null;

export const SHOWS = [
  { key: "all", label: "All", match: () => true },
  { key: "requested", label: "Waiting for approval", match: (r: RequestRow) => r.status === "requested" },
  { key: "unpaid", label: "Approved, not paid back yet", match: (r: RequestRow) => UNPAID.includes(r.status) },
  { key: "review", label: "Reimbursements to review", match: (r: RequestRow) => r.status === "reimbursement_submitted" },
  { key: "topay", label: "To pay back", match: (r: RequestRow) => r.status === "reimbursement_approved" },
  { key: "paid", label: "Paid back", match: (r: RequestRow) => r.status === "reimbursed" },
  { key: "closed", label: "Turned down or withdrawn", match: (r: RequestRow) => CLOSED.includes(r.status) },
  { key: "noreceipt", label: "Receipt missing, not paid back yet", match: noReceipt },
];

const value = (r: RequestRow) => Number(amountOf(r).value ?? 0);
const newest = (a: RequestRow, b: RequestRow) => b.created_at.localeCompare(a.created_at);

export const SORTS: { key: string; label: string; compare: (a: RequestRow, b: RequestRow, eventName: (id: string) => string) => number }[] = [
  { key: "newest", label: "Newest first", compare: newest },
  { key: "oldest", label: "Oldest first", compare: (a, b) => newest(b, a) },
  { key: "largest", label: "Largest amount", compare: (a, b) => value(b) - value(a) || newest(a, b) },
  { key: "smallest", label: "Smallest amount", compare: (a, b) => value(a) - value(b) || newest(a, b) },
  { key: "event", label: "By event", compare: (a, b, name) => name(a.event_id).localeCompare(name(b.event_id)) || a.event_id.localeCompare(b.event_id) || newest(a, b) },
];

export const totalOf = (rows: RequestRow[]) => rows.reduce((n, r) => n + value(r), 0);

export const unpaidRows = (rows: RequestRow[]) => rows.filter(SHOWS[2].match);
/** What the club still owes, or will owe, on a request that is approved but not paid back. */
export const owed = (r: RequestRow) => Number(r.payback_amount ?? r.approved_amount ?? 0);
export const countNoReceipt = (rows: RequestRow[]) => rows.filter(noReceipt).length;

export const requestsHref = (params: { event?: string; show?: string; sort?: string }) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  const s = q.toString();
  return `/os/finance/requests${s ? `?${s}` : ""}`;
};
