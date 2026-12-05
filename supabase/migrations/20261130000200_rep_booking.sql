-- First Year Rep interview booking (joinwec.ca/apply/first-year-rep/interview).
--
-- A shortlisted applicant enters the email they applied with and their last name,
-- picks a 30-minute time, and is booked with whichever interviewer is free then:
-- Rishabh (VP Finance) first, Sami (VP Operations) when Rishabh is not free.
--
-- ⛔ NO EMAIL GOES TO AN APPLICANT. The interviewer sends the meeting link by hand,
-- from their own mailbox, and marks it "Link sent" on /os/applications. WEC OS only
-- tells the interviewer: a notification and an email that name no applicant.
--
-- LOCKING. A slot is one interviewer at one time. The booking takes the slot with
-- FOR UPDATE SKIP LOCKED and only while it is still empty, and the slot's
-- application_id is UNIQUE, so a time can never be booked twice and an applicant can
-- never hold two times. The second of two clicks on the same last free time gets
-- "That time was just taken".
--
-- RULES (his, 30 Nov 2026): no booking, change or cancel inside 3 hours of the slot;
-- booking closes Friday 11 December 2026 at 11:59pm Toronto time.
--
-- ⛔ Slots are emptied when the round closes (application_id ON DELETE SET NULL, and
-- api.rep_close_round deletes every application).

-- ─── Statuses ────────────────────────────────────────────────────────────────
-- "to_invite" is shown as "Not booked". "invited" is gone: the page does the inviting.
alter table hiring.rep_interviews drop constraint if exists rep_interviews_status_check;
update hiring.rep_interviews set status = 'to_invite' where status = 'invited';
alter table hiring.rep_interviews add constraint rep_interviews_status_check
  check (status in ('to_invite', 'booked', 'link_sent', 'interviewed', 'no_show', 'rebook'));
alter table hiring.rep_interviews add column meeting_url text not null default ''
  check (length(meeting_url) <= 500);

-- ─── Slots ───────────────────────────────────────────────────────────────────
create table hiring.rep_slots (
  id uuid primary key default gen_random_uuid(),
  interviewer_id uuid not null references hiring.rep_reviewers(executive_id) on delete cascade,
  starts_at timestamptz not null,
  -- Lower goes first when two interviewers are free at the same time.
  priority int not null default 2,
  application_id uuid unique references hiring.rep_applications(id) on delete set null,
  booked_at timestamptz,
  unique (interviewer_id, starts_at)
);
create index rep_slots_open on hiring.rep_slots (starts_at) where application_id is null;
alter table hiring.rep_slots enable row level security;
revoke all on hiring.rep_slots from public, anon, authenticated;

create function private.rep_booking_closes() returns timestamptz
language sql stable set search_path = '' as $$
  select timestamptz '2026-12-11 23:59:59 America/Toronto'
$$;

create function private.rep_booking_notice() returns interval
language sql immutable set search_path = '' as $$
  select interval '3 hours'
$$;

-- The times he and Rishabh gave on 30 Nov 2026 (Toronto time), cut into 30-minute
-- slots. Looked up by position, the same way the reviewer list was filled.
do $$
declare
  n int;
begin
  with who as (
    select distinct on (p.title) p.title, a.executive_id
    from os.position_assignments a
    join os.positions p on p.id = a.position_id
    join os.executives e on e.id = a.executive_id
    join hiring.rep_reviewers r on r.executive_id = a.executive_id
    where p.title in ('VP Finance', 'VP Operations') and e.status = 'active' and a.during @> private.today()
    order by p.title, a.executive_id
  ), windows (title, day, from_, to_) as (values
    ('VP Finance', '2026-12-01', '12:00', '16:00'),
    ('VP Finance', '2026-12-02', '12:00', '16:00'),
    ('VP Finance', '2026-12-03', '12:00', '16:00'),
    ('VP Finance', '2026-12-04', '12:00', '16:00'),
    ('VP Finance', '2026-12-07', '12:00', '16:00'),
    ('VP Finance', '2026-12-08', '12:00', '16:00'),
    ('VP Finance', '2026-12-09', '12:00', '16:00'),
    ('VP Finance', '2026-12-10', '12:00', '16:00'),
    ('VP Finance', '2026-12-11', '12:00', '16:00'),
    ('VP Operations', '2026-12-01', '12:00', '13:30'),
    ('VP Operations', '2026-12-01', '15:30', '18:00'),
    ('VP Operations', '2026-12-02', '09:00', '11:00'),
    ('VP Operations', '2026-12-02', '18:00', '20:00'),
    ('VP Operations', '2026-12-03', '10:00', '15:00'),
    ('VP Operations', '2026-12-04', '18:00', '20:00'),
    ('VP Operations', '2026-12-05', '11:00', '16:00'),
    ('VP Operations', '2026-12-07', '10:00', '14:00'),
    ('VP Operations', '2026-12-07', '16:00', '19:00'),
    ('VP Operations', '2026-12-08', '12:00', '15:00'),
    ('VP Operations', '2026-12-10', '10:00', '17:00'),
    ('VP Operations', '2026-12-11', '10:00', '17:00')
  )
  insert into hiring.rep_slots (interviewer_id, starts_at, priority)
  select w.executive_id, s, case when x.title = 'VP Finance' then 1 else 2 end
  from windows x
  join who w on w.title = x.title
  cross join lateral generate_series(
    ((x.day || ' ' || x.from_)::timestamp) at time zone 'America/Toronto',
    ((x.day || ' ' || x.to_)::timestamp) at time zone 'America/Toronto' - interval '30 minutes',
    interval '30 minutes') s
  on conflict (interviewer_id, starts_at) do nothing;
  get diagnostics n = row_count;
  raise notice 'rep_slots: % slots added', n;
  -- Fail the whole push rather than open a booking page with no times on it.
  -- A database with no accounts at all (a fresh local or test stack, before its
  -- seed) has nobody to book with, so there is nothing to fail.
  if exists (select 1 from os.executives)
     and (select count(distinct interviewer_id) from hiring.rep_slots) < 2 then
    raise exception 'rep_slots: expected slots for both VP Finance and VP Operations (active, on the reviewer list); found % interviewer(s). Nothing was applied.',
      (select count(distinct interviewer_id) from hiring.rep_slots);
  end if;
end $$;

-- ─── Who is booking ──────────────────────────────────────────────────────────
-- A shortlisted applicant whose Western email matches and whose name ends with the
-- last name typed (case and spacing ignored). Null for anyone else.
create function private.rep_applicant_for(p_email text, p_last text) returns uuid
language sql stable security definer set search_path = '' as $$
  select a.id
  from hiring.rep_applications a
  join hiring.rep_shortlist l on l.application_id = a.id
  where a.western_email = lower(trim(coalesce(p_email, '')))
    and length(regexp_replace(coalesce(p_last, ''), '\s', '', 'g')) >= 2
    and (' ' || lower(regexp_replace(trim(a.name), '\s+', ' ', 'g')))
        like ('% ' || lower(regexp_replace(regexp_replace(trim(p_last), '[%_\\]', '', 'g'), '\s+', ' ', 'g')))
  limit 1
$$;

-- Tells an interviewer, on the site and by email, without naming the applicant.
create function private.rep_tell(p_who uuid, p_app uuid, p_slot uuid, p_what text, p_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare
  key_ text := 'rep:' || p_what || ':' || p_app || ':' || p_slot || ':' || floor(extract(epoch from clock_timestamp()) * 1000000)::bigint;
begin
  if p_who is null then return; end if;
  perform private.notify(p_who, case when p_what = 'booked' then 'rep.booked' else 'rep.cancelled' end,
    'rep_application', p_app, key_);
  perform private.enqueue('email.rep_booking', 'executive', p_who,
    jsonb_build_object('what', p_what, 'application_id', p_app, 'starts_at', p_at), key_);
  -- Ask the email route to send now rather than at the next 15-minute sweep.
  perform private.wake_email_worker();
end $$;

-- ─── The applicant's side (service role only, through /api/rep-booking) ─────
create function api.service_rep_booking_lookup(p_email text, p_last text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  app uuid := private.rep_applicant_for(p_email, p_last);
  a hiring.rep_applications;
  s hiring.rep_slots;
begin
  if app is null then return null; end if;
  select * into a from hiring.rep_applications where id = app;
  select * into s from hiring.rep_slots where application_id = app;
  return jsonb_build_object(
    'name', a.name, 'program', a.program, 'year', a.year, 'email', a.western_email,
    'open', now() <= private.rep_booking_closes(),
    'booked_at', s.starts_at,
    'can_change', s.starts_at is null or s.starts_at > now() + private.rep_booking_notice()
  );
end $$;

-- Every time with at least one free slot, at least 3 hours away, before the close.
-- Null for anyone who is not a shortlisted applicant, so the times are never public.
create function api.service_rep_booking_times(p_email text, p_last text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.rep_applicant_for(p_email, p_last) is null then return null; end if;
  return coalesce((
    select jsonb_agg(t order by t)
    from (select distinct s.starts_at as t from hiring.rep_slots s
          where s.application_id is null
            and s.starts_at > now() + private.rep_booking_notice()
            and s.starts_at <= private.rep_booking_closes()) x
  ), '[]');
end $$;

create function api.service_rep_book(p_email text, p_last text, p_starts_at timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  app uuid := private.rep_applicant_for(p_email, p_last);
  old hiring.rep_slots;
  new_ hiring.rep_slots;
begin
  if app is null then
    raise exception 'We could not find a shortlisted application with that email and last name.' using errcode = 'P0404';
  end if;
  -- Hold their shortlist place for the rest of this booking: taking someone off the
  -- list waits for it, and a booking waits for a removal (then finds nothing).
  perform 1 from hiring.rep_shortlist where application_id = app for share;
  if not found then
    raise exception 'We could not find a shortlisted application with that email and last name.' using errcode = 'P0404';
  end if;
  if now() > private.rep_booking_closes() then
    raise exception 'Interview booking has closed.' using errcode = 'P0410';
  end if;
  if p_starts_at is null or p_starts_at <= now() + private.rep_booking_notice() or p_starts_at > private.rep_booking_closes() then
    raise exception 'That time is too soon or no longer open. Pick another.' using errcode = 'P0422';
  end if;
  select * into old from hiring.rep_slots where application_id = app for update;
  if found and old.starts_at = p_starts_at then
    return jsonb_build_object('starts_at', old.starts_at, 'unchanged', true);
  end if;
  if found and old.starts_at <= now() + private.rep_booking_notice() then
    raise exception 'Your interview is less than 3 hours away, so it can no longer be changed.' using errcode = 'P0422';
  end if;
  select * into new_ from hiring.rep_slots
  where starts_at = p_starts_at and application_id is null
  order by priority, id
  limit 1
  for update skip locked;
  if not found then
    raise exception 'That time was just taken. Pick another.' using errcode = 'P0409';
  end if;
  if old.id is not null then
    update hiring.rep_slots set application_id = null, booked_at = null where id = old.id;
  end if;
  begin
    update hiring.rep_slots set application_id = app, booked_at = now()
    where id = new_.id and application_id is null;
  exception when unique_violation then
    raise exception 'You already have a booking. Refresh the page to see it.' using errcode = 'P0409';
  end;
  if not found then
    raise exception 'That time was just taken. Pick another.' using errcode = 'P0409';
  end if;
  insert into hiring.rep_interviews (application_id, interviewer_id, interview_at, status, meeting_url, updated_by, updated_at)
  values (app, new_.interviewer_id, new_.starts_at, 'booked', '', null, now())
  on conflict (application_id) do update set
    interviewer_id = excluded.interviewer_id, interview_at = excluded.interview_at, status = 'booked',
    meeting_url = case when hiring.rep_interviews.interviewer_id is not distinct from excluded.interviewer_id
                        and hiring.rep_interviews.interview_at is not distinct from excluded.interview_at
                       then hiring.rep_interviews.meeting_url else '' end,
    updated_by = null, updated_at = now();
  if old.id is not null then
    perform private.rep_tell(old.interviewer_id, app, old.id, 'cancelled', old.starts_at);
  end if;
  perform private.rep_tell(new_.interviewer_id, app, new_.id, 'booked', new_.starts_at);
  perform private.audit(case when old.id is null then 'rep.booked' else 'rep.rebooked' end, 'rep_application', app,
    jsonb_build_object('starts_at', new_.starts_at, 'interviewer', new_.interviewer_id));
  return jsonb_build_object('starts_at', new_.starts_at, 'unchanged', false);
end $$;

create function api.service_rep_cancel(p_email text, p_last text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  app uuid := private.rep_applicant_for(p_email, p_last);
  old hiring.rep_slots;
begin
  if app is null then
    raise exception 'We could not find a shortlisted application with that email and last name.' using errcode = 'P0404';
  end if;
  perform 1 from hiring.rep_shortlist where application_id = app for share;
  if not found then
    raise exception 'We could not find a shortlisted application with that email and last name.' using errcode = 'P0404';
  end if;
  select * into old from hiring.rep_slots where application_id = app for update;
  if not found then return; end if;
  if old.starts_at <= now() + private.rep_booking_notice() then
    raise exception 'Your interview is less than 3 hours away, so it can no longer be cancelled here.' using errcode = 'P0422';
  end if;
  update hiring.rep_slots set application_id = null, booked_at = null where id = old.id;
  update hiring.rep_interviews set interviewer_id = null, interview_at = null, status = 'to_invite', meeting_url = '',
    updated_by = null, updated_at = now()
  where application_id = app;
  perform private.rep_tell(old.interviewer_id, app, old.id, 'cancelled', old.starts_at);
  perform private.audit('rep.booking_cancelled', 'rep_application', app, jsonb_build_object('starts_at', old.starts_at));
end $$;

-- ─── The reviewers' side ─────────────────────────────────────────────────────
-- Status, decision, note and meeting link, each optional: null leaves it as it is.
-- Who interviews and when come only from the booking.
create function api.rep_update_interview(
  p_id uuid, p_status text default null, p_decision text default null, p_note text default null, p_meeting_url text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  url_ text := trim(coalesce(p_meeting_url, ''));
begin
  perform private.require_rep_reviewer();
  if not exists (select 1 from hiring.rep_applications where id = p_id) then
    raise exception 'Not found' using errcode = 'P0404';
  end if;
  if not exists (select 1 from hiring.rep_shortlist where application_id = p_id) then
    raise exception 'Only applicants on the shortlist can be tracked.' using errcode = 'P0409';
  end if;
  if p_status is not null and p_status not in ('to_invite', 'booked', 'link_sent', 'interviewed', 'no_show', 'rebook') then
    raise exception 'That status is not one of the choices.' using errcode = 'P0422';
  end if;
  if p_decision is not null and p_decision not in ('pending', 'pick', 'offer_sent', 'accepted', 'declined', 'not_selected') then
    raise exception 'That decision is not one of the choices.' using errcode = 'P0422';
  end if;
  if length(coalesce(p_note, '')) > 300 then
    raise exception 'Keep the note to one line.' using errcode = 'P0422';
  end if;
  if p_meeting_url is not null and url_ <> '' and (url_ !~* '^https://[^\s]+$' or length(url_) > 500) then
    raise exception 'The meeting link must start with https://' using errcode = 'P0422';
  end if;
  insert into hiring.rep_interviews (application_id, status, decision, note, meeting_url, updated_by, updated_at)
  values (p_id, coalesce(p_status, 'to_invite'), coalesce(p_decision, 'pending'), trim(coalesce(p_note, '')),
          case when p_meeting_url is null then '' else url_ end, auth.uid(), now())
  on conflict (application_id) do update set
    status = coalesce(p_status, hiring.rep_interviews.status),
    decision = coalesce(p_decision, hiring.rep_interviews.decision),
    note = case when p_note is null then hiring.rep_interviews.note else trim(p_note) end,
    meeting_url = case when p_meeting_url is null then hiring.rep_interviews.meeting_url else url_ end,
    updated_by = auth.uid(), updated_at = now();
  perform private.audit('rep.interview_updated', 'rep_application', p_id,
    jsonb_strip_nulls(jsonb_build_object('status', p_status, 'decision', p_decision,
      'link', case when p_meeting_url is null then null else url_ <> '' end)));
end $$;

-- The interviewer cannot make it: the slot is removed (so nobody else books a time
-- they cannot do) and the applicant is marked "Needs to rebook". The reviewer emails
-- the applicant by hand.
create function api.rep_release(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s hiring.rep_slots;
begin
  perform private.require_rep_reviewer();
  select * into s from hiring.rep_slots where application_id = p_id for update;
  if not found then
    raise exception 'This applicant has no booking to release.' using errcode = 'P0409';
  end if;
  delete from hiring.rep_slots where id = s.id;
  update hiring.rep_interviews set interviewer_id = null, interview_at = null, status = 'rebook', meeting_url = '',
    updated_by = auth.uid(), updated_at = now()
  where application_id = p_id;
  perform private.audit('rep.booking_released', 'rep_application', p_id,
    jsonb_build_object('starts_at', s.starts_at, 'interviewer', s.interviewer_id));
end $$;

-- The old form's save: who and when now come from the booking only.
drop function api.rep_set_interview(uuid, uuid, timestamptz, text, text, text);

-- Frees the time of someone leaving the shortlist and tells their interviewer.
create function private.rep_free_slot_of(p_app uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s hiring.rep_slots;
begin
  select * into s from hiring.rep_slots where application_id = p_app for update;
  if not found then return; end if;
  update hiring.rep_slots set application_id = null, booked_at = null where id = s.id;
  if s.starts_at > now() then
    perform private.rep_tell(s.interviewer_id, p_app, s.id, 'cancelled', s.starts_at);
  end if;
end $$;

-- Taking someone off the shortlist by hand (the scoring page) also frees their time
-- and clears their booking, the same as "Move up" does. Otherwise unchanged from
-- 20261111000100_rep_reviews.sql.
create or replace function api.rep_set_shortlist(p_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_rep_reviewer();
  if not exists (select 1 from hiring.rep_applications where id = p_id) then
    raise exception 'Not found' using errcode = 'P0404';
  end if;
  if not exists (select 1 from hiring.rep_scores where application_id = p_id and reviewer_id = auth.uid()) then
    raise exception 'Score this applicant before changing the shortlist.' using errcode = 'P0409';
  end if;
  if not p_on then
    delete from hiring.rep_shortlist where application_id = p_id;
    perform private.rep_free_slot_of(p_id);
    update hiring.rep_interviews set interviewer_id = null, interview_at = null, meeting_url = '',
      status = case when status in ('booked', 'link_sent', 'rebook') then 'to_invite' else status end,
      updated_by = auth.uid(), updated_at = now()
    where application_id = p_id;
    return;
  end if;
  -- One at a time, so two reviewers cannot both take the tenth place.
  lock table hiring.rep_shortlist in share row exclusive mode;
  if exists (select 1 from hiring.rep_shortlist where application_id = p_id) then return; end if;
  if (select count(*) from hiring.rep_shortlist) >= 10 then
    raise exception 'The shortlist is full (10). Remove someone first.' using errcode = 'P0409';
  end if;
  insert into hiring.rep_shortlist (application_id, added_by) values (p_id, auth.uid());
end $$;

-- "Move up" also frees the leaving applicant's time for someone else.
create or replace function api.rep_promote(p_out uuid, p_in uuid, p_decision text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_rep_reviewer();
  if p_decision is null or p_decision not in ('declined', 'not_selected') then
    raise exception 'Say why they are leaving the list: declined or not selected.' using errcode = 'P0422';
  end if;
  lock table hiring.rep_shortlist in share row exclusive mode;
  if not exists (select 1 from hiring.rep_shortlist where application_id = p_out) then
    raise exception 'That applicant is not on the shortlist.' using errcode = 'P0409';
  end if;
  if not exists (select 1 from hiring.rep_applications where id = p_in) then
    raise exception 'Not found' using errcode = 'P0404';
  end if;
  if private.rep_is_tracked(p_in) then
    raise exception 'That applicant is already on the list or was taken off it.' using errcode = 'P0409';
  end if;
  if not exists (select 1 from hiring.rep_scores where application_id = p_in) then
    raise exception 'Only a scored applicant can move up.' using errcode = 'P0409';
  end if;
  -- Off the list first (this waits for any booking of theirs in progress), then free
  -- their time and tell the interviewer.
  delete from hiring.rep_shortlist where application_id = p_out;
  perform private.rep_free_slot_of(p_out);
  insert into hiring.rep_interviews (application_id, decision, updated_by, updated_at)
  values (p_out, p_decision, auth.uid(), now())
  on conflict (application_id) do update set
    decision = excluded.decision, interviewer_id = null, interview_at = null,
    status = case when hiring.rep_interviews.status in ('booked', 'link_sent', 'rebook') then 'to_invite' else hiring.rep_interviews.status end,
    meeting_url = '', updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  insert into hiring.rep_shortlist (application_id, added_by) values (p_in, auth.uid());
  perform private.audit('rep.promoted', 'rep_application', p_in,
    jsonb_build_object('replaced', p_out, 'reason', p_decision));
end $$;

-- ─── The tracker ─────────────────────────────────────────────────────────────
-- No scores on the list (scoring is over); the applicant's own page has them.
-- Booked people first, by time; then everyone else by name.
create or replace function api.rep_tracker() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_rep_reviewer();
  return jsonb_build_object(
    'me', auth.uid(),
    'can_close_round', private.can_close_rep_round(),
    'application_count', (select count(*) from hiring.rep_applications),
    'closes_at', private.rep_booking_closes(),
    'slots', coalesce((
      select jsonb_agg(jsonb_build_object('name', x.name, 'free', x.free, 'booked', x.booked) order by x.priority, x.name)
      from (
        select coalesce(e.preferred_name, e.full_name) as name, min(s.priority) as priority,
          count(*) filter (where s.application_id is null and s.starts_at > now()) as free,
          count(*) filter (where s.application_id is not null) as booked
        from hiring.rep_slots s join os.executives e on e.id = s.interviewer_id
        group by e.id, e.preferred_name, e.full_name
      ) x
    ), '[]'),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'name', a.name, 'year', a.year, 'program', a.program,
        'interviewer_id', i.interviewer_id,
        'interviewer', (select coalesce(e.preferred_name, e.full_name) from os.executives e where e.id = i.interviewer_id),
        'interview_at', i.interview_at,
        'mine', i.interviewer_id is not distinct from auth.uid() and i.interviewer_id is not null,
        'status', coalesce(i.status, 'to_invite'),
        'decision', coalesce(i.decision, 'pending'),
        'note', coalesce(i.note, ''),
        'meeting_url', coalesce(i.meeting_url, ''),
        'updated_at', i.updated_at,
        'updated_by', (select coalesce(e.preferred_name, e.full_name) from os.executives e where e.id = i.updated_by)
      ) order by i.interview_at nulls last, a.name)
      from hiring.rep_shortlist l
      join hiring.rep_applications a on a.id = l.application_id
      left join hiring.rep_interviews i on i.application_id = a.id
    ), '[]'),
    'dropped', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'name', a.name, 'decision', i.decision, 'note', i.note, 'updated_at', i.updated_at
      ) order by i.updated_at desc)
      from hiring.rep_interviews i
      join hiring.rep_applications a on a.id = i.application_id
      where not exists (select 1 from hiring.rep_shortlist l where l.application_id = a.id)
    ), '[]'),
    'waitlist', coalesce((
      select jsonb_agg(w.j order by w.avg desc, w.name)
      from (
        select a.name, avg(s.total) as avg, jsonb_build_object(
          'id', a.id, 'name', a.name, 'year', a.year, 'program', a.program,
          'average', round(avg(s.total)::numeric, 1), 'scored_by', count(*)
        ) as j
        from hiring.rep_applications a
        join hiring.rep_scores s on s.application_id = a.id
        where not exists (select 1 from hiring.rep_shortlist l where l.application_id = a.id)
          and not exists (select 1 from hiring.rep_interviews i where i.application_id = a.id)
        group by a.id
      ) w
    ), '[]')
  );
end $$;

create or replace function api.rep_tracked(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  i hiring.rep_interviews;
begin
  perform private.require_rep_reviewer();
  if not exists (select 1 from hiring.rep_applications where id = p_id) then
    raise exception 'Not found' using errcode = 'P0404';
  end if;
  if private.rep_is_tracked(p_id) is not true then
    return null;
  end if;
  select * into i from hiring.rep_interviews where application_id = p_id;
  return jsonb_build_object(
    'shortlisted', exists (select 1 from hiring.rep_shortlist where application_id = p_id),
    'scores', private.rep_all_scores(p_id),
    'interviewer_id', i.interviewer_id,
    'interviewer', (select coalesce(e.preferred_name, e.full_name) from os.executives e where e.id = i.interviewer_id),
    'interview_at', i.interview_at,
    'mine', i.interviewer_id is not null and i.interviewer_id = auth.uid(),
    'status', coalesce(i.status, 'to_invite'),
    'decision', coalesce(i.decision, 'pending'),
    'note', coalesce(i.note, ''),
    'meeting_url', coalesce(i.meeting_url, '')
  );
end $$;

-- ─── Emails to the interviewer ──────────────────────────────────────────────
-- What the email route may send: the address, booked or cancelled, the time, and a
-- link to the applicant's page in WEC OS. Never a name, an email or an answer.
-- "pending" is the nightly reminder's count of interviews still waiting for a link.
create function api.service_claim_rep_emails(p_limit int default 40)
returns table (job_id uuid, email text, preferred_name text, what text, starts_at timestamptz,
  application_id uuid, pending int)
language plpgsql security definer set search_path = '' as $$
declare
  j record;
  addr text;
  nm text;
  wants boolean;
  cnt int;
begin
  for j in
    select * from os.jobs where kind in ('email.rep_booking', 'email.rep_reminder') and state in ('pending', 'failed')
      and next_run_at <= now()
    order by next_run_at limit least(greatest(coalesce(p_limit, 40), 1), 100) for update skip locked
  loop
    addr := null;
    select e.email, coalesce(nullif(e.preferred_name, ''), split_part(e.full_name, ' ', 1)) into addr, nm
    from os.executives e where e.id = j.entity_id and e.status in ('active', 'invited');
    select coalesce((select n.email_digest
        and not (case when j.kind = 'email.rep_reminder' then false
                      when j.payload->>'what' = 'cancelled' then 'rep.cancelled' = any (n.muted_kinds)
                      else 'rep.booked' = any (n.muted_kinds) end)
      from os.notification_preferences n where n.executive_id = j.entity_id), true) into wants;
    select count(*) into cnt from hiring.rep_interviews i
    where i.interviewer_id = j.entity_id and i.status = 'booked' and i.interview_at > now();
    if addr is null or not wants or (j.kind = 'email.rep_reminder' and cnt = 0) then
      update os.jobs set state = 'done', finished_at = now() where id = j.id;
      continue;
    end if;
    update os.jobs set state = 'running', attempts = attempts + 1 where id = j.id;
    update os.notifications n set emailed_at = now()
    where n.recipient_id = j.entity_id and n.dedupe_key = j.dedupe_key and n.emailed_at is null;
    job_id := j.id; email := addr; preferred_name := nm; pending := cnt;
    what := case when j.kind = 'email.rep_reminder' then 'reminder' else coalesce(j.payload->>'what', 'booked') end;
    starts_at := nullif(j.payload->>'starts_at', '')::timestamptz;
    application_id := nullif(j.payload->>'application_id', '')::uuid;
    return next;
  end loop;
end $$;

-- Every evening: one email to each interviewer who still has links to send.
create function private.enqueue_rep_reminders() returns int
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  n int := 0;
begin
  for r in
    select distinct i.interviewer_id from hiring.rep_interviews i
    where i.interviewer_id is not null and i.status = 'booked' and i.interview_at > now()
  loop
    perform private.enqueue('email.rep_reminder', 'executive', r.interviewer_id, '{}',
      'rep-reminder:' || r.interviewer_id || ':' || private.today());
    n := n + 1;
  end loop;
  if n > 0 then perform private.wake_email_worker(); end if;
  return n;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- 01:00 UTC is 8pm in Toronto (EST).
    perform cron.schedule('wec-rep-link-reminder', '0 1 * * *', 'select private.enqueue_rep_reminders()');
  else
    raise notice 'pg_cron is not available: no nightly rep link reminder';
  end if;
end $$;

grant execute on function api.service_rep_booking_lookup(text, text), api.service_rep_booking_times(text, text),
  api.service_rep_book(text, text, timestamptz), api.service_rep_cancel(text, text),
  api.service_claim_rep_emails(int) to service_role;
grant execute on function api.rep_set_shortlist(uuid, boolean), api.rep_update_interview(uuid, text, text, text, text), api.rep_release(uuid),
  api.rep_tracker(), api.rep_tracked(uuid), api.rep_promote(uuid, uuid, text) to authenticated;

-- Keep this the last step of any migration that adds functions (see 20261031000900_os_finalize.sql).
revoke execute on all functions in schema api, private from public;
