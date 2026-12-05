import { dbQuery } from "./helpers";

const exec = (email: string) => `(select id from os.executives where email = '${email}')`;
const first = (out: string) => out.split("\n")[0];

/** An approved event with vp.events as its lead and dir.content on one of its projects. */
export async function seedFinanceEvent(name: string) {
  const id = first(await dbQuery(`insert into os.events (name, tier, starts_at, status, submitted_by, estimated_budget, academic_year_id)
    values ('${name}', 'C', now() + interval '200 days', 'approved', ${exec("vp.events@wec.test")}, 800, private.current_year()) returning id`));
  await dbQuery(`insert into os.event_leads (event_id, executive_id) values ('${id}', ${exec("vp.events@wec.test")});
    with p as (insert into os.projects (kind, event_id, owning_department_id, name, status)
      values ('EVENT', '${id}', (select id from os.departments where slug = 'content'), '${name} content', 'active') returning id)
    insert into os.project_participants (project_id, executive_id) select id, ${exec("dir.content@wec.test")} from p`);
  return id;
}

type Stage = "requested" | "approved" | "reimbursement_submitted" | "reimbursement_approved" | "reimbursed";
const ORDER: Stage[] = ["requested", "approved", "reimbursement_submitted", "reimbursement_approved", "reimbursed"];

/** A request written straight into the database at a given step, for screens that only need to be looked at. */
export async function seedRequest(event: string, by: string, item: string, estimate: number, stage: Stage, opts: { approved?: number; actual?: number; boughtDaysAgo?: number; noReceiptReason?: string | null } = {}) {
  const at = (s: Stage) => ORDER.indexOf(stage) >= ORDER.indexOf(s);
  const approved = opts.approved ?? estimate;
  const vp = exec("vp.finance@wec.test");
  const id = first(await dbQuery(`insert into os.expense_requests (event_id, requester_id, item, estimated_amount, status,
      approved_amount, decided_by, decided_at, actual_amount, purchased_on, receipt_missing_reason, reimbursement_submitted_at, reimbursement_decided_by, reimbursement_decided_at, paid_by, paid_at)
    values ('${event}', ${exec(by)}, '${item}', ${estimate}, '${stage}',
      ${at("approved") ? approved : "null"}, ${at("approved") ? vp : "null"}, ${at("approved") ? "now() - interval '3 days'" : "null"},
      ${at("reimbursement_submitted") ? opts.actual ?? approved : "null"}, ${at("reimbursement_submitted") ? `current_date - ${opts.boughtDaysAgo ?? 1}` : "null"}, ${at("reimbursement_submitted") ? opts.noReceiptReason === null ? "null" : `'${opts.noReceiptReason ?? "Paid cash at the market, no receipt"}'` : "null"}, ${at("reimbursement_submitted") ? "now() - interval '1 day'" : "null"},
      ${at("reimbursement_approved") ? vp : "null"}, ${at("reimbursement_approved") ? "now()" : "null"},
      ${at("reimbursed") ? vp : "null"}, ${at("reimbursed") ? "now()" : "null"}) returning id`));
  await dbQuery(`insert into os.expense_history (request_id, action, actor_id, amount) values ('${id}', 'requested', ${exec(by)}, ${estimate})`);
  if (at("approved")) await dbQuery(`insert into os.expense_history (request_id, action, actor_id, amount) values ('${id}', 'approved', ${vp}, ${approved})`);
  if (at("reimbursement_submitted")) await dbQuery(`insert into os.expense_history (request_id, action, actor_id, amount) values ('${id}', 'reimbursement_submitted', ${exec(by)}, ${opts.actual ?? approved})`);
  return id;
}

export async function setBudget(event: string, amount: number) {
  await dbQuery(`insert into os.event_budgets (event_id, amount) values ('${event}', ${amount}) on conflict (event_id) do update set amount = excluded.amount`);
}

/** Out of the way of the other specs, which expect each team to have one event's work. */
export async function archiveFinanceEvent(event: string) {
  await dbQuery(`update os.projects set archived_at = now() where event_id = '${event}';
    update os.events set status = 'archived', archived_at = now() where id = '${event}';`);
}

/** Marks a request whose reimbursement was sent as turned down, as the VP Finance's decision would. */
export async function rejectReimbursement(request: string) {
  await dbQuery(`update os.expense_requests set status = 'reimbursement_rejected', reimbursement_decided_by = ${exec("vp.finance@wec.test")}, reimbursement_decided_at = now() where id = '${request}'`);
}
