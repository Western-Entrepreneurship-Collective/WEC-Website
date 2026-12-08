-- Finance: expense requests for events, the reimbursement that follows, and a budget per
-- event. One row per request, one status for where it stands, and a history of every step.
-- Only the VP Finance decides; a requester sees their own requests, the VP Finance (finance.manage)
-- sees everything, and nobody else sees any of it. Not even the audit log carries amounts.

-- ─── The permission ─────────────────────────────────────────────────────────
insert into os.permissions (key, action, description) values
  ('finance.manage', 'approve', 'Approve expense requests and reimbursements, mark them paid back, and set each event''s budget');

-- Granted to exactly one seat. If the title ever differs, fail loudly instead of
-- quietly giving the permission to nobody (or to two seats).
do $$
declare n integer;
begin
  insert into os.permission_grants (permission_key, position_id)
  select 'finance.manage', id from os.positions where title = 'VP Finance';
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'Expected one VP Finance position, found %', n;
  end if;
end $$;

-- ─── Tables ─────────────────────────────────────────────────────────────────
create table os.event_budgets (
  event_id uuid primary key references os.events (id) on delete restrict,
  amount numeric(10, 2) not null check (amount >= 0),
  note text not null default '' check (length(note) <= 1000),
  set_by uuid references os.executives (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger event_budgets_touch before update on os.event_budgets for each row execute function private.touch_updated_at();
alter table os.event_budgets enable row level security;
grant select on os.event_budgets to authenticated;

-- Status is the single source of truth.
--   requested -> approved -> reimbursement_submitted -> reimbursement_approved -> reimbursed
--   requested -> rejected, requested or approved -> withdrawn
--   reimbursement_submitted -> reimbursement_returned (then submitted again) or reimbursement_rejected
create table os.expense_requests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references os.events (id) on delete restrict,
  requester_id uuid not null references os.executives (id) on delete restrict,
  item text not null check (length(trim(item)) between 1 and 160),
  reason text not null default '' check (length(reason) <= 2000),
  estimated_amount numeric(10, 2) not null check (estimated_amount > 0),
  status text not null default 'requested' check (status in (
    'requested', 'approved', 'rejected', 'withdrawn', 'reimbursement_submitted', 'reimbursement_returned',
    'reimbursement_approved', 'reimbursement_rejected', 'reimbursed')),
  approved_amount numeric(10, 2) check (approved_amount > 0),
  decided_by uuid references os.executives (id) on delete set null,
  decided_at timestamptz,
  actual_amount numeric(10, 2) check (actual_amount > 0),
  -- What the club pays back: what the person paid, but never more than was approved. The
  -- one place this rule lives; every total and every screen reads this column.
  payback_amount numeric(10, 2) generated always as (
    case when actual_amount is null then null else least(actual_amount, approved_amount) end) stored,
  purchased_on date,
  receipt_missing_reason text check (receipt_missing_reason is null or length(trim(receipt_missing_reason)) between 1 and 1000),
  reimbursement_submitted_at timestamptz,
  reimbursement_decided_by uuid references os.executives (id) on delete set null,
  reimbursement_decided_at timestamptz,
  paid_by uuid references os.executives (id) on delete set null,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint approved_has_amount check (
    status not in ('approved', 'reimbursement_submitted', 'reimbursement_returned', 'reimbursement_approved',
      'reimbursement_rejected', 'reimbursed')
    or (approved_amount is not null and decided_at is not null)),
  constraint requested_not_decided check (status <> 'requested' or (approved_amount is null and decided_at is null)),
  constraint rejected_has_decision check (status <> 'rejected' or decided_at is not null),
  constraint reimbursement_has_actual check (
    status not in ('reimbursement_submitted', 'reimbursement_returned', 'reimbursement_approved',
      'reimbursement_rejected', 'reimbursed')
    or (actual_amount is not null and purchased_on is not null and reimbursement_submitted_at is not null)),
  constraint submitted_not_decided check (status <> 'reimbursement_submitted' or reimbursement_decided_at is null),
  constraint reimbursement_decided check (
    status not in ('reimbursement_returned', 'reimbursement_approved', 'reimbursement_rejected', 'reimbursed')
    or reimbursement_decided_at is not null),
  constraint reimbursed_has_payment check (status <> 'reimbursed' or paid_at is not null)
);
create index expense_requests_event on os.expense_requests (event_id, status);
create index expense_requests_requester on os.expense_requests (requester_id);
create trigger expense_requests_touch before update on os.expense_requests for each row execute function private.touch_updated_at();
alter table os.expense_requests enable row level security;
grant select on os.expense_requests to authenticated;

-- The timeline. Decision notes live here, and nothing here ever changes.
create table os.expense_history (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references os.expense_requests (id) on delete restrict,
  action text not null check (action in ('requested', 'edited', 'approved', 'rejected', 'withdrawn',
    'reimbursement_submitted', 'reimbursement_approved', 'reimbursement_returned', 'reimbursement_rejected', 'reimbursed')),
  actor_id uuid references os.executives (id) on delete set null,
  note text not null default '',
  amount numeric(10, 2),
  created_at timestamptz not null default now()
);
create index expense_history_request on os.expense_history (request_id, created_at);
create trigger expense_history_no_change before update or delete on os.expense_history
  for each row execute function private.forbid_change();
alter table os.expense_history enable row level security;
grant select on os.expense_history to authenticated;

-- ─── Who sees what ──────────────────────────────────────────────────────────
-- Who may ask for money on an event: its leads, and the people on its projects.
create function private.can_request_expense(p_event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_active_exec(), false) and (
    exists (select 1 from os.event_leads l where l.event_id = p_event and l.executive_id = auth.uid())
    or exists (
      select 1 from os.projects p
      where p.event_id = p_event and p.kind = 'EVENT' and p.archived_at is null and p.status <> 'cancelled'
        and (
          p.lead_executive_id = auth.uid()
          or exists (select 1 from os.project_participants pp where pp.project_id = p.id and pp.executive_id = auth.uid())
          or exists (
            select 1 from os.tasks t
            where t.project_id = p.id and t.assigned_to = auth.uid() and t.status <> 'cancelled'
          )
        )
    )
  )
$$;

-- A request is read by whoever made it, and by the VP Finance (finance.manage). Event
-- leads see only their own requests, like anyone else.
create function private.can_read_expense(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_active_exec(), false) and exists (
    select 1 from os.expense_requests r
    where r.id = p_id and (r.requester_id = auth.uid() or coalesce(private.has_perm('finance.manage'), false))
  )
$$;

-- Helpers a policy calls run as the querying role, so they need EXECUTE. They answer
-- only about the caller.
grant execute on function private.can_read_expense(uuid) to authenticated;

create policy read_budget on os.event_budgets for select to authenticated using (coalesce(private.is_active_exec(), false) and coalesce(private.has_perm('finance.manage'), false));
create policy read_expense on os.expense_requests for select to authenticated using (private.can_read_expense(id));
create policy read_expense on os.expense_history for select to authenticated using (private.can_read_expense(request_id));

-- ─── Receipts ───────────────────────────────────────────────────────────────
-- Files live in os.attachments and the private bucket, as for tasks. Anyone who can read
-- the request can open its receipts; only the requester changes them, and only while the
-- request is with the requester (approved, or sent back).
alter table os.attachments drop constraint attachments_entity_type_check;
alter table os.attachments add constraint attachments_entity_type_check
  check (entity_type in ('task', 'meeting', 'sop', 'expense'));

create or replace function private.can_read_attachment_entity(p_type text, p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_type
    when 'task' then private.can_read_task(p_id)
    when 'meeting' then private.can_read_meeting(p_id)
    when 'sop' then private.can_read_sop(p_id)
    when 'expense' then private.can_read_expense(p_id)
    else false
  end
$$;

create or replace function api.prepare_attachment(p_type text, p_entity uuid, p_file_name text, p_content_type text, p_size bigint)
returns table (attachment_id uuid, storage_path text)
language plpgsql security definer set search_path = '' as $$
declare
  limit_mb int := coalesce((select (value #>> '{}')::int from os.settings where key = 'upload_limit_mb'), 10);
  aid uuid := gen_random_uuid();
  safe_name text := regexp_replace(coalesce(p_file_name, 'file'), '[^A-Za-z0-9._-]+', '_', 'g');
  path_ text;
  x record;
begin
  perform private.require_active();
  if private.can_read_attachment_entity(p_type, p_entity) is not true then perform private.not_found(); end if;
  if p_type = 'expense' then
    select * into x from os.expense_requests where id = p_entity;
    if x.requester_id is distinct from auth.uid() then
      raise exception 'You do not have permission for that' using errcode = 'P0403';
    end if;
    if x.status not in ('approved', 'reimbursement_returned') then
      raise exception 'Receipts can only be added while you are preparing the reimbursement' using errcode = 'P0409';
    end if;
  elsif p_type not in ('task', 'meeting', 'sop') then
    perform private.not_found();
  elsif (p_type = 'task' and private.can_edit_task(p_entity) is not true)
     or (p_type = 'meeting' and private.can_manage_meeting(p_entity) is not true)
     or (p_type = 'sop' and private.can_manage_sop(p_entity) is not true) then
    raise exception 'You do not have permission for that' using errcode = 'P0403';
  end if;
  -- An archive takes no new files, whichever kind of record it is.
  if p_type = 'task' then
    perform private.assert_project_writable((select project_id from os.tasks where id = p_entity));
  elsif (p_type = 'meeting' and exists (select 1 from os.meetings where id = p_entity and archived_at is not null))
     or (p_type = 'sop' and exists (select 1 from os.sops where id = p_entity and archived_at is not null)) then
    raise exception 'That record is archived and read-only' using errcode = 'P0409';
  end if;
  if p_size <= 0 or p_size > limit_mb * 1024 * 1024 then
    raise exception 'Files can be up to % MB', limit_mb using errcode = 'P0422';
  end if;
  if not (p_content_type = any (private.allowed_upload_types())) then
    raise exception 'That file type is not accepted' using errcode = 'P0422';
  end if;
  path_ := p_type || '/' || p_entity || '/' || aid || '/' || right(safe_name, 120);
  insert into os.attachments (id, entity_type, entity_id, storage_path, file_name, content_type, size_bytes, uploaded_by)
  values (aid, p_type, p_entity, path_, p_file_name, p_content_type, p_size, auth.uid());
  attachment_id := aid; storage_path := path_;
  return next;
end $$;

create or replace function api.confirm_attachment(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a record;
  x record;
begin
  perform private.require_active();
  select * into a from os.attachments where id = p_id and uploaded_by = auth.uid() for update;
  if not found then perform private.not_found(); end if;
  -- A receipt is only accepted while the request is with its requester. Locking the
  -- request keeps a submit and an upload from passing each other.
  if a.entity_type = 'expense' then
    select * into x from os.expense_requests where id = a.entity_id for update;
    if not found then perform private.not_found(); end if;
    if x.status not in ('approved', 'reimbursement_returned') then
      raise exception 'Receipts can only be added while you are preparing the reimbursement' using errcode = 'P0409';
    end if;
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'os-attachments' and o.name = a.storage_path) then
    raise exception 'The upload did not finish' using errcode = 'P0409';
  end if;
  update os.attachments set confirmed_at = now() where id = p_id;
  perform private.audit('attachment.added', a.entity_type, a.entity_id, jsonb_build_object('attachment_id', p_id));
end $$;

-- Returns the file's path, so the server can remove it from Storage afterward.
create function api.remove_expense_receipt(p_attachment uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  a record;
  x record;
begin
  perform private.require_active();
  select * into a from os.attachments where id = p_attachment and entity_type = 'expense' for update;
  if not found then perform private.not_found(); end if;
  select * into x from os.expense_requests where id = a.entity_id for update;
  if not found or private.can_read_expense(x.id) is not true then perform private.not_found(); end if;
  if x.requester_id <> auth.uid() then
    raise exception 'You do not have permission for that' using errcode = 'P0403';
  end if;
  if x.status not in ('approved', 'reimbursement_returned') then
    raise exception 'Receipts can only be removed while you are preparing the reimbursement' using errcode = 'P0409';
  end if;
  delete from os.attachments where id = p_attachment;
  perform private.audit('attachment.removed', 'expense', x.id, jsonb_build_object('attachment_id', p_attachment));
  return a.storage_path;
end $$;
grant execute on function api.remove_expense_receipt(uuid) to authenticated;

-- ─── Small helpers ──────────────────────────────────────────────────────────
-- Money in dollars and cents: more than $0 (or $0 or more where zero makes sense), two decimals at most.
create function private.require_money(p_amount numeric, p_allow_zero boolean default false) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_amount is null then
    raise exception 'Enter an amount' using errcode = 'P0422';
  end if;
  if p_amount <> round(p_amount, 2) then
    raise exception 'Use dollars and cents, like 12.50' using errcode = 'P0422';
  end if;
  if p_amount < 0 or (p_amount = 0 and not p_allow_zero) then
    raise exception 'The amount must be more than $0' using errcode = 'P0422';
  end if;
  if p_amount >= 100000000 then
    raise exception 'That amount is too large' using errcode = 'P0422';
  end if;
end $$;

create function private.log_expense(p_id uuid, p_action text, p_note text, p_amount numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into os.expense_history (request_id, action, actor_id, note, amount)
  values (p_id, p_action, auth.uid(), coalesce(p_note, ''), p_amount);
end $$;

-- ─── Asking for money ───────────────────────────────────────────────────────
create function api.save_expense_request(p_id uuid, p_event uuid, p_item text, p_reason text, p_amount numeric, p_expected timestamptz default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  ev record;
  item_ text := trim(coalesce(p_item, ''));
  reason_ text := trim(coalesce(p_reason, ''));
  rid uuid := p_id;
begin
  perform private.require_active();
  if rid is null then
    if private.can_request_expense(p_event) is not true then
      raise exception 'Only the people working on this event can ask for money for it' using errcode = 'P0403';
    end if;
    select * into ev from os.events where id = p_event for share;
    if ev.status not in ('approved', 'in_progress') then
      raise exception 'Expenses can only be requested for events that are approved or under way' using errcode = 'P0409';
    end if;
  else
    select * into r from os.expense_requests where id = rid for update;
    if not found or private.can_read_expense(rid) is not true then perform private.not_found(); end if;
    if r.requester_id <> auth.uid() then
      raise exception 'Only the person who asked can change this request' using errcode = 'P0403';
    end if;
    perform private.check_version(p_expected, r.updated_at);
    if r.status <> 'requested' then
      raise exception 'This request has been decided and can''t be edited' using errcode = 'P0409';
    end if;
    if p_event is not null and p_event <> r.event_id then
      raise exception 'A request can''t move to another event' using errcode = 'P0422';
    end if;
  end if;
  if length(item_) not between 1 and 160 then
    raise exception 'Say what you are buying, in 160 characters or fewer' using errcode = 'P0422';
  end if;
  if length(reason_) > 2000 then
    raise exception 'Keep the reason under 2,000 characters' using errcode = 'P0422';
  end if;
  perform private.require_money(p_amount);
  if rid is null then
    insert into os.expense_requests (event_id, requester_id, item, reason, estimated_amount)
    values (p_event, auth.uid(), item_, reason_, p_amount)
    returning id into rid;
    perform private.log_expense(rid, 'requested', '', p_amount);
    perform private.audit('expense.requested', 'expense', rid, jsonb_build_object('status', 'requested'));
  else
    update os.expense_requests set item = item_, reason = reason_, estimated_amount = p_amount where id = rid;
    perform private.log_expense(rid, 'edited', '', p_amount);
    perform private.audit('expense.edited', 'expense', rid, jsonb_build_object('status', 'requested', 'fields', jsonb_build_array('item', 'reason', 'estimated_amount')));
  end if;
  return rid;
end $$;
grant execute on function api.save_expense_request(uuid, uuid, text, text, numeric, timestamptz) to authenticated;

create function api.withdraw_expense_request(p_id uuid, p_expected timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  perform private.require_active();
  select * into r from os.expense_requests where id = p_id for update;
  if not found or private.can_read_expense(p_id) is not true then perform private.not_found(); end if;
  if r.requester_id <> auth.uid() then
    raise exception 'Only the person who asked can withdraw this request' using errcode = 'P0403';
  end if;
  perform private.check_version(p_expected, r.updated_at);
  if r.status not in ('requested', 'approved') then
    raise exception 'This request can''t be withdrawn now' using errcode = 'P0409';
  end if;
  update os.expense_requests set status = 'withdrawn' where id = p_id;
  perform private.log_expense(p_id, 'withdrawn', '', null);
  perform private.audit('expense.withdrawn', 'expense', p_id, jsonb_build_object('from', r.status, 'to', 'withdrawn'));
end $$;
grant execute on function api.withdraw_expense_request(uuid, timestamptz) to authenticated;

-- ─── Deciding ───────────────────────────────────────────────────────────────
create function api.decide_expense_request(p_id uuid, p_decision text, p_amount numeric, p_note text, p_expected timestamptz)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  note_ text := trim(coalesce(p_note, ''));
begin
  perform private.require_active();
  perform private.require_perm('finance.manage');
  if p_expected is null then
    raise exception 'Reload the page and try again' using errcode = 'P0422';
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Choose approve or reject' using errcode = 'P0422';
  end if;
  select * into r from os.expense_requests where id = p_id for update;
  if not found then perform private.not_found(); end if;
  perform private.check_version(p_expected, r.updated_at);
  if r.status <> 'requested' then
    raise exception 'This request has already been decided' using errcode = 'P0409';
  end if;
  if length(note_) > 2000 then
    raise exception 'Keep the note under 2,000 characters' using errcode = 'P0422';
  end if;
  if p_decision = 'approved' then
    perform private.require_money(p_amount);
    update os.expense_requests set status = 'approved', approved_amount = p_amount, decided_by = auth.uid(), decided_at = now()
    where id = p_id;
    perform private.log_expense(p_id, 'approved', note_, p_amount);
  else
    if note_ = '' then
      raise exception 'Say why this is being rejected' using errcode = 'P0422';
    end if;
    update os.expense_requests set status = 'rejected', decided_by = auth.uid(), decided_at = now() where id = p_id;
    perform private.log_expense(p_id, 'rejected', note_, null);
  end if;
  perform private.audit('expense.' || (case p_decision when 'approved' then 'approved' else 'rejected' end), 'expense', p_id,
    jsonb_build_object('from', 'requested', 'to', p_decision));
end $$;
grant execute on function api.decide_expense_request(uuid, text, numeric, text, timestamptz) to authenticated;

-- ─── Getting paid back ──────────────────────────────────────────────────────
create function api.submit_reimbursement(p_id uuid, p_actual numeric, p_purchased_on date, p_no_receipt_reason text, p_expected timestamptz default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  reason_ text := trim(coalesce(p_no_receipt_reason, ''));
  has_receipt boolean;
begin
  perform private.require_active();
  select * into r from os.expense_requests where id = p_id for update;
  if not found or private.can_read_expense(p_id) is not true then perform private.not_found(); end if;
  if r.requester_id <> auth.uid() then
    raise exception 'Only the person who asked can ask to be paid back' using errcode = 'P0403';
  end if;
  perform private.check_version(p_expected, r.updated_at);
  if r.status not in ('approved', 'reimbursement_returned') then
    raise exception 'This request isn''t ready for a reimbursement' using errcode = 'P0409';
  end if;
  perform private.require_money(p_actual);
  if p_purchased_on is null then
    raise exception 'Say when you bought it' using errcode = 'P0422';
  end if;
  if p_purchased_on > private.today() then
    raise exception 'The purchase date can''t be in the future' using errcode = 'P0422';
  end if;
  if length(reason_) > 1000 then
    raise exception 'Keep the reason under 1,000 characters' using errcode = 'P0422';
  end if;
  has_receipt := exists (
    select 1 from os.attachments a where a.entity_type = 'expense' and a.entity_id = p_id and a.confirmed_at is not null);
  if not has_receipt and reason_ = '' then
    raise exception 'Add the receipt, or say why there isn''t one.' using errcode = 'P0422';
  end if;
  update os.expense_requests set
    status = 'reimbursement_submitted', actual_amount = p_actual, purchased_on = p_purchased_on,
    receipt_missing_reason = case when has_receipt then null else reason_ end,
    reimbursement_submitted_at = now(), reimbursement_decided_by = null, reimbursement_decided_at = null
  where id = p_id;
  perform private.log_expense(p_id, 'reimbursement_submitted', '', p_actual);
  perform private.audit('expense.reimbursement_submitted', 'expense', p_id,
    jsonb_build_object('from', r.status, 'to', 'reimbursement_submitted', 'receipt', has_receipt));
end $$;
grant execute on function api.submit_reimbursement(uuid, numeric, date, text, timestamptz) to authenticated;

create function api.decide_reimbursement(p_id uuid, p_decision text, p_note text, p_expected timestamptz)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  note_ text := trim(coalesce(p_note, ''));
  to_ text;
begin
  perform private.require_active();
  perform private.require_perm('finance.manage');
  if p_expected is null then
    raise exception 'Reload the page and try again' using errcode = 'P0422';
  end if;
  if p_decision not in ('approved', 'returned', 'rejected') then
    raise exception 'Choose approve, send back or reject' using errcode = 'P0422';
  end if;
  select * into r from os.expense_requests where id = p_id for update;
  if not found then perform private.not_found(); end if;
  perform private.check_version(p_expected, r.updated_at);
  if r.status <> 'reimbursement_submitted' then
    raise exception 'There is no reimbursement waiting for a decision' using errcode = 'P0409';
  end if;
  if p_decision <> 'approved' and note_ = '' then
    raise exception 'Say what needs to change, or why this is being rejected' using errcode = 'P0422';
  end if;
  if length(note_) > 2000 then
    raise exception 'Keep the note under 2,000 characters' using errcode = 'P0422';
  end if;
  to_ := 'reimbursement_' || p_decision;
  update os.expense_requests set status = to_, reimbursement_decided_by = auth.uid(), reimbursement_decided_at = now()
  where id = p_id;
  perform private.log_expense(p_id, to_, note_, case when p_decision = 'approved' then r.payback_amount else r.actual_amount end);
  perform private.audit('expense.' || to_, 'expense', p_id, jsonb_build_object('from', 'reimbursement_submitted', 'to', to_));
end $$;
grant execute on function api.decide_reimbursement(uuid, text, text, timestamptz) to authenticated;

create function api.mark_reimbursed(p_id uuid, p_note text, p_expected timestamptz)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  note_ text := trim(coalesce(p_note, ''));
begin
  perform private.require_active();
  perform private.require_perm('finance.manage');
  if p_expected is null then
    raise exception 'Reload the page and try again' using errcode = 'P0422';
  end if;
  select * into r from os.expense_requests where id = p_id for update;
  if not found then perform private.not_found(); end if;
  perform private.check_version(p_expected, r.updated_at);
  if r.status <> 'reimbursement_approved' then
    raise exception 'Only an approved reimbursement can be marked as paid back' using errcode = 'P0409';
  end if;
  if length(note_) > 2000 then
    raise exception 'Keep the note under 2,000 characters' using errcode = 'P0422';
  end if;
  update os.expense_requests set status = 'reimbursed', paid_by = auth.uid(), paid_at = now() where id = p_id;
  perform private.log_expense(p_id, 'reimbursed', note_, r.payback_amount);
  perform private.audit('expense.reimbursed', 'expense', p_id, jsonb_build_object('from', 'reimbursement_approved', 'to', 'reimbursed'));
end $$;
grant execute on function api.mark_reimbursed(uuid, text, timestamptz) to authenticated;

-- ─── Budgets ────────────────────────────────────────────────────────────────
create function api.set_event_budget(p_event uuid, p_amount numeric, p_note text default '')
returns void
language plpgsql security definer set search_path = '' as $$
declare
  ev record;
  note_ text := trim(coalesce(p_note, ''));
begin
  perform private.require_active();
  perform private.require_perm('finance.manage');
  if private.can_read_event(p_event) is not true then perform private.not_found(); end if;
  select * into ev from os.events where id = p_event for share;
  if not found then perform private.not_found(); end if;
  if ev.status = 'archived' then
    raise exception 'This event is archived' using errcode = 'P0409';
  end if;
  perform private.require_money(p_amount, true);
  if length(note_) > 1000 then
    raise exception 'Keep the note under 1,000 characters' using errcode = 'P0422';
  end if;
  insert into os.event_budgets (event_id, amount, note, set_by) values (p_event, p_amount, note_, auth.uid())
  on conflict (event_id) do update set amount = excluded.amount, note = excluded.note, set_by = excluded.set_by;
  perform private.audit('budget.set', 'event', p_event, jsonb_build_object('fields', jsonb_build_array('amount', 'note')));
end $$;
grant execute on function api.set_event_budget(uuid, numeric, text) to authenticated;

-- ─── The numbers ────────────────────────────────────────────────────────────
-- Rejected, withdrawn and rejected-reimbursement requests count nowhere. The club never pays
-- more than was approved, so once a purchase is sent in every money total uses the smaller of
-- what was paid and what was approved (payback_amount); what a person paid above the
-- approved amount is theirs and is not club spending.
--   approved:  the approved amounts, cumulative (still includes what was later spent).
--   spent:     the club's share of purchases sent in: payback_amount, cumulative (includes paid back).
--   paid_back: payback_amount of requests marked paid back.
--   remaining: the budget less what is committed (the approved amount until a purchase is sent
--              in, payback_amount after), ignoring requests still waiting for a decision.
create function private.event_finance_numbers(p_event uuid)
returns table (budget numeric, estimated_budget numeric, pending numeric, approved numeric, spent numeric, paid_back numeric, remaining numeric)
language sql stable security definer set search_path = '' as $$
  select b.amount, e.estimated_budget, x.pending, x.approved, x.spent, x.paid_back,
    case when b.amount is null then null else b.amount - x.committed end
  from os.events e
  left join os.event_budgets b on b.event_id = e.id
  cross join lateral (
    select
      coalesce(sum(r.estimated_amount) filter (where r.status = 'requested'), 0) as pending,
      coalesce(sum(r.approved_amount) filter (where r.status in ('approved', 'reimbursement_submitted',
        'reimbursement_returned', 'reimbursement_approved', 'reimbursed')), 0) as approved,
      coalesce(sum(r.payback_amount) filter (where r.status in ('reimbursement_submitted', 'reimbursement_returned',
        'reimbursement_approved', 'reimbursed')), 0) as spent,
      coalesce(sum(r.payback_amount) filter (where r.status = 'reimbursed'), 0) as paid_back,
      coalesce(sum(case when r.status = 'approved' then r.approved_amount else r.payback_amount end) filter (where r.status in (
        'approved', 'reimbursement_submitted', 'reimbursement_returned', 'reimbursement_approved', 'reimbursed')), 0) as committed
    from os.expense_requests r where r.event_id = e.id
  ) x
  where e.id = p_event
$$;

create function api.event_finance(p_event uuid)
returns table (budget numeric, estimated_budget numeric, pending numeric, approved numeric, spent numeric, paid_back numeric, remaining numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_active();
  perform private.require_perm('finance.manage');
  if private.can_read_event(p_event) is not true then perform private.not_found(); end if;
  return query select n.budget, n.estimated_budget, n.pending, n.approved, n.spent, n.paid_back, n.remaining
    from private.event_finance_numbers(p_event) n;
end $$;
grant execute on function api.event_finance(uuid) to authenticated;

create function api.finance_overview(p_year uuid default null)
returns table (event_id uuid, event_name text, starts_at timestamptz, status text,
  budget numeric, estimated_budget numeric, pending numeric, approved numeric, spent numeric, paid_back numeric, remaining numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_active();
  perform private.require_perm('finance.manage');
  return query
    select e.id, e.name, e.starts_at, e.status, n.budget, n.estimated_budget, n.pending, n.approved, n.spent, n.paid_back, n.remaining
    from os.events e
    cross join lateral private.event_finance_numbers(e.id) n
    where e.academic_year_id = coalesce(p_year, private.current_year()) and private.can_read_event(e.id)
    order by e.starts_at, e.name;
end $$;
grant execute on function api.finance_overview(uuid) to authenticated;

-- The events the caller can ask for money on, for the request form.
create function api.my_expense_events() returns table (id uuid, name text, starts_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_active();
  return query
    select e.id, e.name, e.starts_at from os.events e
    where e.status in ('approved', 'in_progress') and private.can_request_expense(e.id)
    order by e.starts_at, e.name;
end $$;
grant execute on function api.my_expense_events() to authenticated;

-- Keep this the last step of any migration that adds functions.
revoke execute on all functions in schema api, private from public;
