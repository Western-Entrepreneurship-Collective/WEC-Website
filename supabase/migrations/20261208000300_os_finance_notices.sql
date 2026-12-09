-- Finance, second step: who is told, own requests on the record, and no paying back until the
-- club can pay. Decided by the VP Operations on 8 Dec 2026:
--   * The VP Finance may decide and pay back their own requests, but every such step is put on
--     the record where someone else sees it: the audit log, and the President, who is told and
--     can open the request (a second signing officer, as the USC finance rules expect).
--   * Every step tells the person who has to act next, in the inbox and the daily email.
--   * Nobody is marked paid back while the club has no account to pay from (WEC_ROLES: "cannot
--     pay anyone back yet"; paybacks start after ratification). A system administrator turns
--     `expense_payouts_open` on under Admin, Settings once it can.
-- This file only adds: the functions and checks of the first finance migration are unchanged.

-- ─── The switch ─────────────────────────────────────────────────────────────
insert into os.settings (key, value, description) values
  ('expense_payouts_open', 'false', 'Whether the VP Finance can mark expense reimbursements as paid back. Leave off until the club has an account to pay from.');

-- ─── Who holds a permission, for anyone, not only the caller ────────────────
-- private.has_perm answers for the caller; notices need it for other people.
create function private.exec_has_perm(p_exec uuid, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.exec_is_active(p_exec), false) and exists (
    select 1 from os.permission_grants g
    where g.permission_key = p_key and (
      g.executive_id = p_exec
      or g.org_role in (select org_role from private.exec_positions(p_exec))
      or g.position_id in (select position_id from private.exec_positions(p_exec))
      or g.department_id in (select department_id from private.exec_positions(p_exec))
    )
  )
$$;

-- An own-request step goes to every President except the one who took it. If that leaves
-- nobody (the President is acting as VP Finance, or the seat is empty), the system
-- administrators are told instead, so someone other than the actor always sees it.
create function private.notify_own_request(p_id uuid, p_dedupe text) returns void
language plpgsql security definer set search_path = '' as $$
declare h uuid; told int := 0;
begin
  for h in
    select distinct a.executive_id from os.position_assignments a
    join os.positions p on p.id = a.position_id
    where p.org_role = 'president' and a.during @> private.today() and a.executive_id is distinct from auth.uid()
  loop
    perform private.notify(h, 'expense.own_request', 'expense', p_id, p_dedupe);
    told := told + 1;
  end loop;
  if told = 0 then
    for h in select s.executive_id from os.system_admins s where s.executive_id is distinct from auth.uid() loop
      perform private.notify(h, 'expense.own_request', 'expense', p_id, p_dedupe);
    end loop;
  end if;
end $$;

create function private.notify_finance(p_kind text, p_id uuid, p_dedupe text) returns void
language plpgsql security definer set search_path = '' as $$
declare h uuid;
begin
  for h in select e.id from os.executives e where e.status = 'active' and private.exec_has_perm(e.id, 'finance.manage') loop
    if h is distinct from auth.uid() then
      perform private.notify(h, p_kind, 'expense', p_id, p_dedupe);
    end if;
  end loop;
end $$;

-- ─── Who reads a request ────────────────────────────────────────────────────
-- As before (the requester, and the VP Finance), plus the President (and the system administrators,
-- who are told when no other President is) for any request on which
-- the person who asked also took a finance step. Keyed on the request's own history, so the
-- President keeps access after that person leaves the seat, and gains none to requests they
-- made before holding it.
create or replace function private.can_read_expense(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_active_exec(), false) and exists (
    select 1 from os.expense_requests r
    where r.id = p_id and (
      r.requester_id = auth.uid()
      or coalesce(private.has_perm('finance.manage'), false)
      or ((coalesce(private.is_president(), false) or coalesce(private.is_admin(), false)) and exists (
        select 1 from os.expense_history h
        where h.request_id = r.id and h.actor_id = r.requester_id
          and h.action in ('approved', 'rejected', 'reimbursement_approved', 'reimbursement_returned', 'reimbursement_rejected', 'reimbursed')))
    )
  )
$$;

-- ─── Paying back stays shut until the club can pay ──────────────────────────
-- Checked on the row, so every way of reaching 'reimbursed' meets it. Migrations and the local
-- seed have no signed-in person and are not held by it. Only true opens it: any other value
-- typed under Admin, Settings keeps it shut rather than raising an error.
create function private.expense_payout_gate() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'reimbursed' and old.status is distinct from 'reimbursed' and auth.uid() is not null
     and coalesce((select value in ('true'::jsonb, '"true"'::jsonb) from os.settings where key = 'expense_payouts_open'), false) is not true then
    raise exception 'Paying back is switched off until the club has an account to pay from. A system administrator turns it on under Admin, Settings.' using errcode = 'P0409';
  end if;
  return new;
end $$;
create trigger expense_payout_gate before update of status on os.expense_requests
  for each row execute function private.expense_payout_gate();

-- ─── Notices, and own requests on the record ────────────────────────────────
-- One place for every notice, keyed on the change of status, so each api function stays as it
-- was. Nobody is told about their own action. The dedupe keys carry the moment of the step, so
-- a reimbursement sent back and sent again gives a new notice each time.
create function private.expense_notices() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  stamp text := extract(epoch from clock_timestamp())::text;
begin
  if tg_op = 'INSERT' then
    perform private.notify_finance('expense.requested', new.id, 'expense.requested:' || new.id);
    return null;
  end if;
  if new.status is not distinct from old.status then return null; end if;

  if new.status in ('approved', 'rejected') then
    if new.requester_id is distinct from auth.uid() then
      perform private.notify(new.requester_id, 'expense.decided', 'expense', new.id, 'expense.decided:' || new.id);
    end if;
  elsif new.status = 'reimbursement_submitted' then
    perform private.notify_finance('expense.reimbursement_submitted', new.id, 'expense.reimbursement_submitted:' || new.id || ':' || stamp);
  elsif new.status in ('reimbursement_approved', 'reimbursement_returned', 'reimbursement_rejected') then
    if new.requester_id is distinct from auth.uid() then
      perform private.notify(new.requester_id, 'expense.reimbursement_decided', 'expense', new.id, 'expense.reimbursement_decided:' || new.id || ':' || stamp);
    end if;
  elsif new.status = 'reimbursed' then
    if new.requester_id is distinct from auth.uid() then
      perform private.notify(new.requester_id, 'expense.reimbursed', 'expense', new.id, 'expense.reimbursed:' || new.id);
    end if;
  end if;

  -- A finance step taken on one's own request: on the record, and the President is told.
  if auth.uid() is not null and new.requester_id = auth.uid()
     and new.status in ('approved', 'rejected', 'reimbursement_approved', 'reimbursement_returned', 'reimbursement_rejected', 'reimbursed') then
    perform private.audit('expense.own_request', 'expense', new.id, jsonb_build_object('from', old.status, 'to', new.status));
    perform private.notify_own_request(new.id, 'expense.own_request:' || new.id || ':' || new.status || ':' || stamp);
  end if;
  return null;
end $$;
create trigger expense_notices after insert or update of status on os.expense_requests
  for each row execute function private.expense_notices();

-- ─── The inbox can name and open an expense ─────────────────────────────────
-- The same function as before, with the expense case added.
create or replace function api.my_notifications(p_limit int default 50, p_unread_only boolean default false)
returns table (id uuid, kind text, entity_type text, entity_id uuid, title text, read_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.is_active_exec() is not true then return; end if;
  return query
    select n.id, n.kind, n.entity_type, case when r.ok then n.entity_id end,
      case when r.ok then r.title else 'A record you no longer have access to' end,
      n.read_at, n.created_at
    from os.notifications n
    cross join lateral (
      select
        case n.entity_type
          when 'task' then private.can_read_task(n.entity_id)
          when 'project' then private.can_read_project_summary(n.entity_id)
          when 'event' then private.can_read_event(n.entity_id)
          when 'sop' then private.can_read_sop(n.entity_id)
          when 'meeting' then private.can_read_meeting(n.entity_id)
          when 'announcement' then true
          when 'expense' then private.can_read_expense(n.entity_id)
          else false
        end as ok,
        case n.entity_type
          when 'task' then (select t.title from os.tasks t where t.id = n.entity_id)
          when 'project' then (select p.name from os.projects p where p.id = n.entity_id)
          when 'event' then (select e.name from os.events e where e.id = n.entity_id)
          when 'sop' then (select s.title from os.sops s where s.id = n.entity_id)
          when 'meeting' then (select m.title from os.meetings m where m.id = n.entity_id)
          when 'announcement' then (select a.title from os.announcements a where a.id = n.entity_id)
          when 'expense' then (select x.item from os.expense_requests x where x.id = n.entity_id)
        end as title
    ) r
    where n.recipient_id = auth.uid() and (not p_unread_only or n.read_at is null)
    order by n.created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end $$;

-- Keep this the last step of any migration that adds functions.
revoke execute on all functions in schema api, private from public;
