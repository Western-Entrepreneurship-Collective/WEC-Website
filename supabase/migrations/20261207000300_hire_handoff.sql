-- The hire handoff: hiring ends with ONE thing reaching the VP Operations, the
-- person to onboard.
--
-- When a reviewer marks someone Accepted (a Content team application, or a First
-- Year Rep's decision), WEC OS keeps a short hire record (name, Western email,
-- role, team) in hiring.hires and gives the VP Operations seat an onboarding task,
-- with a notification. The applications themselves can then be deleted with
-- "close the round" as before: the hire record does not point at them, so it
-- survives, and everything else about the applicant (answers, resume, ratings,
-- notes) is gone. That is what the forms' privacy notes promise.
--
-- Each hire has a page (/os/hires/[id]) where the VP Operations ticks the four
-- onboarding steps (form sent, form back, team chat, club calendar; all four marks
-- the task done), fixes the details and keeps a private note.
--
-- People hired outside WEC OS can be added by hand on /os/hires, and get the same
-- task. Moving an applicant back off Accepted before the onboarding task is done
-- takes the hire back out and cancels the task.
--
-- Access is the permission hires.manage, granted to the VP Operations SEAT, so it
-- passes to the next VP Operations with the job. private.has_perm has no admin
-- bypass, on purpose.

create table hiring.hires (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('content', 'rep', 'outside')),
  -- The application this came from. Deliberately not a foreign key: the
  -- application is deleted when the round closes and the hire must stay.
  source_id uuid,
  name text not null check (char_length(trim(name)) between 1 and 120),
  western_email text not null check (western_email = lower(western_email) and western_email ~ '^[a-z0-9._%+-]+@uwo\.ca$'),
  role text not null check (char_length(trim(role)) between 1 and 80),
  team text not null check (char_length(trim(team)) between 1 and 80),
  task_id uuid references os.tasks(id) on delete set null,
  added_by uuid references os.executives(id) on delete set null,
  hired_at timestamptz not null default now(),
  -- The onboarding steps the VP Operations ticks off (the 28 Oct onboarding plan):
  -- form sent, form back, added to the team chat, added to the club calendar.
  -- All four ticked marks the onboarding task done.
  form_sent_at timestamptz,
  form_back_at timestamptz,
  chat_added_at timestamptz,
  calendar_added_at timestamptz,
  note text not null default '' check (char_length(note) <= 1000),
  updated_at timestamptz not null default now(),
  unique (source, source_id)
);
alter table hiring.hires enable row level security;
-- No grants: only the security definer functions below read or write it.

insert into os.permissions (key, action, description) values
  ('hires.manage', 'approve',
   'See the people hired through WEC OS, add people hired outside it, and remove a hire once onboarded');

do $$
declare n integer;
begin
  insert into os.permission_grants (permission_key, position_id)
  select 'hires.manage', id from os.positions where title = 'VP Operations';
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'Expected one VP Operations position, found %', n;
  end if;
end $$;

insert into os.settings (key, value, description) values
  ('onboarding_form_url',
   '"https://docs.google.com/forms/d/e/1FAIpQLSeqTVGdfCsWfIb_c5cuzu-xNMBlb3A0RRH6Y8Rs17mN3zj4hg/viewform"'::jsonb,
   'The onboarding form every new hire fills in. Shown on /os/hires and in each onboarding task.');

create function private.require_hires_manager() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.has_perm('hires.manage') is not true then
    raise exception 'Not found' using errcode = 'P0404';
  end if;
end $$;

-- Makes the hire record and the VP Operations' onboarding task. Returns the hire,
-- or null if this application was already handed off.
create function private.hand_off_hire(p_source text, p_source_id uuid, p_name text, p_email text, p_role text, p_team text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  ops uuid;
  dept uuid;
  pid uuid;
  assignee uuid;
  hid uuid;
  tid uuid;
  form_ text;
begin
  insert into hiring.hires (source, source_id, name, western_email, role, team, added_by)
  values (p_source, p_source_id, trim(p_name), lower(trim(p_email)), trim(p_role), trim(p_team), auth.uid())
  on conflict (source, source_id) do nothing
  returning id into hid;
  if hid is null then return null; end if;

  select id into ops from os.departments where slug = 'operations';
  -- Whoever holds the seat, even before their first sign-in; else the team's head.
  select a.executive_id into assignee
  from os.position_assignments a
  join os.positions p on p.id = a.position_id
  join os.executives e on e.id = a.executive_id
  where p.title = 'VP Operations' and e.status <> 'deactivated' and a.during @> private.today()
  order by a.seat_no limit 1;
  if assignee is null then select h into assignee from private.department_heads(ops) h limit 1; end if;

  select id into pid from os.projects where system_key = 'onboarding';
  if pid is null then
    insert into os.projects (kind, owning_department_id, lead_executive_id, name, summary, status, system_key, academic_year_id)
    values ('INTERNAL', ops, assignee, 'Onboarding', 'One task per new hire: send the onboarding form and get them set up.',
            'active', 'onboarding', private.current_year())
    returning id into pid;
  end if;

  select value #>> '{}' into form_ from os.settings where key = 'onboarding_form_url';
  insert into os.tasks (project_id, title, description, requesting_department_id, responsible_department_id, assigned_to, status,
    priority, due_at, due_source, source, template_task_key, visibility)
  values (pid, left('Onboard ' || trim(p_name) || ', ' || trim(p_role), 200),
    trim(p_name) || ' (' || lower(trim(p_email)) || ') was hired: ' || trim(p_role) || ', ' || trim(p_team) || '.' || E'\n\n'
      || 'Send them the onboarding form: ' || coalesce(form_, '(no form set)') || E'\n'
      || 'Then add them to the team chat and the club calendar. Mark this task done once they are set up.',
    ops, ops, assignee, case when assignee is null then 'unassigned' else 'todo' end, 'normal',
    now() + interval '7 days', 'manual', 'automation', 'hire:' || hid, 'restricted')
  returning id into tid;
  update hiring.hires set task_id = tid where id = hid;
  perform private.notify(assignee, 'task.assigned', 'task', tid, 'assigned:' || tid);
  perform private.audit('hire.handed_off', 'hire', hid, jsonb_build_object('source', p_source, 'role', trim(p_role)));
  return hid;
end $$;

-- Takes a hire back out (moved off Accepted, or removed by hand): cancels the
-- onboarding task unless it is already done.
create function private.withdraw_hire(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  delete from hiring.hires where id = p_id returning task_id into t;
  if t is not null then
    update os.tasks set status = 'cancelled', updated_at = now()
     where id = t and status not in ('done', 'cancelled');
  end if;
  perform private.audit('hire.withdrawn', 'hire', p_id);
end $$;

-- Content team: the status column on the application.
create function private.content_hire_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare h uuid;
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' then
    perform private.hand_off_hire('content', new.id, new.name, new.western_email, 'Content team', 'Content');
  elsif old.status = 'accepted' and new.status <> 'accepted' then
    select x.id into h from hiring.hires x
      left join os.tasks t on t.id = x.task_id
     where x.source = 'content' and x.source_id = new.id and coalesce(t.status, '') <> 'done';
    if h is not null then perform private.withdraw_hire(h); end if;
  end if;
  return null;
end $$;

create trigger hand_off_on_accept
  after update of status on hiring.content_applications
  for each row execute function private.content_hire_trigger();

-- First Year Reps: the decision column on the interview record.
create function private.rep_hire_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  a hiring.rep_applications;
  was text := case when tg_op = 'UPDATE' then old.decision end;
  h uuid;
begin
  if new.decision = 'accepted' and was is distinct from 'accepted' then
    select * into a from hiring.rep_applications where id = new.application_id;
    if found then
      perform private.hand_off_hire('rep', a.id, a.name, a.western_email, 'First Year Rep', 'First Year Reps');
    end if;
  elsif was = 'accepted' and new.decision is distinct from 'accepted' then
    select x.id into h from hiring.hires x
      left join os.tasks t on t.id = x.task_id
     where x.source = 'rep' and x.source_id = new.application_id and coalesce(t.status, '') <> 'done';
    if h is not null then perform private.withdraw_hire(h); end if;
  end if;
  return null;
end $$;

create trigger hand_off_on_accept
  after insert or update of decision on hiring.rep_interviews
  for each row execute function private.rep_hire_trigger();

-- The hires list for /os/hires.
create function api.hires_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_hires_manager();
  return jsonb_build_object(
    'form_url', (select value #>> '{}' from os.settings where key = 'onboarding_form_url'),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', h.id, 'source', h.source, 'name', h.name, 'western_email', h.western_email,
        'role', h.role, 'team', h.team, 'hired_at', h.hired_at, 'task_id', h.task_id,
        'task_status', t.status,
        'steps_done', (h.form_sent_at is not null)::int + (h.form_back_at is not null)::int
                      + (h.chat_added_at is not null)::int + (h.calendar_added_at is not null)::int,
        'assignee', (select coalesce(e.preferred_name, e.full_name) from os.executives e where e.id = t.assigned_to),
        'added_by', (select coalesce(e.preferred_name, e.full_name) from os.executives e where e.id = h.added_by)
      ) order by (t.status = 'done') nulls first, h.hired_at desc)
      from hiring.hires h left join os.tasks t on t.id = h.task_id
    ), '[]')
  );
end $$;

-- Someone hired outside WEC OS (no application here). Same record, same task.
create function api.hire_add(p_name text, p_email text, p_role text, p_team text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare hid uuid;
begin
  perform private.require_hires_manager();
  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_role), '') = '' or coalesce(trim(p_team), '') = '' then
    raise exception 'Fill in the name, role and team' using errcode = '22023';
  end if;
  if lower(trim(coalesce(p_email, ''))) !~ '^[a-z0-9._%+-]+@uwo\.ca$' then
    raise exception 'Use their Western email (ending in @uwo.ca)' using errcode = '22023';
  end if;
  hid := private.hand_off_hire('outside', gen_random_uuid(), p_name, p_email, p_role, p_team);
  return hid;
end $$;

-- Removes a hire from the list (onboarded, or added by mistake). Cancels the task
-- if it is not done yet.
create function api.hire_remove(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_hires_manager();
  if not exists (select 1 from hiring.hires where id = p_id) then
    raise exception 'Not found' using errcode = 'P0404';
  end if;
  perform private.withdraw_hire(p_id);
end $$;

-- One hire in full, for /os/hires/[id].
create function api.hire_get(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  h hiring.hires;
  t os.tasks;
begin
  perform private.require_hires_manager();
  select * into h from hiring.hires where id = p_id;
  if not found then raise exception 'Not found' using errcode = 'P0404'; end if;
  select * into t from os.tasks where id = h.task_id;
  return jsonb_build_object(
    'id', h.id, 'source', h.source, 'name', h.name, 'western_email', h.western_email, 'role', h.role, 'team', h.team,
    'hired_at', h.hired_at, 'note', h.note, 'updated_at', h.updated_at,
    'form_sent_at', h.form_sent_at, 'form_back_at', h.form_back_at,
    'chat_added_at', h.chat_added_at, 'calendar_added_at', h.calendar_added_at,
    'task_id', h.task_id, 'task_status', t.status, 'task_due_at', t.due_at,
    'assignee', (select coalesce(e.preferred_name, e.full_name) from os.executives e where e.id = t.assigned_to),
    'added_by', (select coalesce(e.preferred_name, e.full_name) from os.executives e where e.id = h.added_by),
    'form_url', (select value #>> '{}' from os.settings where key = 'onboarding_form_url')
  );
end $$;

-- Fix a hire's details (a typo, a new role) and the private note. The task title
-- follows the new name and role while onboarding is still open.
create function api.hire_update(p_id uuid, p_name text, p_email text, p_role text, p_team text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t uuid;
begin
  perform private.require_hires_manager();
  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_role), '') = '' or coalesce(trim(p_team), '') = '' then
    raise exception 'Fill in the name, role and team' using errcode = '22023';
  end if;
  if lower(trim(coalesce(p_email, ''))) !~ '^[a-z0-9._%+-]+@uwo\.ca$' then
    raise exception 'Use their Western email (ending in @uwo.ca)' using errcode = '22023';
  end if;
  update hiring.hires
     set name = trim(p_name), western_email = lower(trim(p_email)), role = trim(p_role), team = trim(p_team),
         note = coalesce(trim(p_note), ''), updated_at = now()
   where id = p_id
  returning task_id into t;
  if not found then raise exception 'Not found' using errcode = 'P0404'; end if;
  update os.tasks set title = left('Onboard ' || trim(p_name) || ', ' || trim(p_role), 200), updated_at = now()
   where id = t and status not in ('done', 'cancelled');
  -- The audit says what changed, never the note or the email.
  perform private.audit('hire.updated', 'hire', p_id, jsonb_build_object('role', trim(p_role), 'team', trim(p_team)));
end $$;

-- Tick or untick one onboarding step. All four ticked marks the onboarding task
-- done; unticking one reopens it.
create function api.hire_set_step(p_id uuid, p_step text, p_done boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  h hiring.hires;
  all_done boolean;
begin
  perform private.require_hires_manager();
  if p_step not in ('form_sent', 'form_back', 'chat_added', 'calendar_added') or p_done is null then
    raise exception 'Unknown step' using errcode = '22023';
  end if;
  update hiring.hires set
    form_sent_at      = case when p_step = 'form_sent'      then case when p_done then coalesce(form_sent_at, now()) end      else form_sent_at end,
    form_back_at      = case when p_step = 'form_back'      then case when p_done then coalesce(form_back_at, now()) end      else form_back_at end,
    chat_added_at     = case when p_step = 'chat_added'     then case when p_done then coalesce(chat_added_at, now()) end     else chat_added_at end,
    calendar_added_at = case when p_step = 'calendar_added' then case when p_done then coalesce(calendar_added_at, now()) end else calendar_added_at end,
    updated_at = now()
  where id = p_id
  returning * into h;
  if not found then raise exception 'Not found' using errcode = 'P0404'; end if;
  all_done := h.form_sent_at is not null and h.form_back_at is not null and h.chat_added_at is not null and h.calendar_added_at is not null;
  if all_done then
    update os.tasks set status = 'done', completed_at = now(), updated_at = now()
     where id = h.task_id and status not in ('done', 'cancelled');
  else
    update os.tasks set status = 'in_progress', completed_at = null, updated_at = now()
     where id = h.task_id and (status = 'done' or (status = 'todo' and (h.form_sent_at is not null or h.form_back_at is not null
                                 or h.chat_added_at is not null or h.calendar_added_at is not null)));
  end if;
  perform private.audit('hire.step', 'hire', p_id, jsonb_build_object('step', p_step, 'done', p_done));
  return jsonb_build_object('onboarded', all_done);
end $$;

grant execute on function api.hires_list(), api.hire_add(text, text, text, text), api.hire_remove(uuid),
  api.hire_get(uuid), api.hire_update(uuid, text, text, text, text, text), api.hire_set_step(uuid, text, boolean) to authenticated;

-- Keep this the last step of any migration that adds functions (see 20261031000900_os_finalize.sql).
revoke execute on all functions in schema api, private from public;
