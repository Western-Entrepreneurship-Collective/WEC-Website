-- Tracking the First Year Rep interviews in WEC OS (/os/applications).
--
-- Scoring is done and the reviewers agreed the shortlist, so the page becomes a
-- tracker for the shortlisted applicants: who interviews them, when, how it went,
-- and the decision. Nothing here changes an application, a score or a shortlist
-- place that already exists.
--
-- WHO: the same reviewers as the scoring (hiring.rep_reviewers). Anyone else gets
-- "Not found", as before.
--
-- BLIND SCORING still holds everywhere else: api.rep_list and api.rep_get are not
-- changed. Only the tracker shows every score, and only for applicants who are on
-- the shortlist or have an interview record.
--
-- ⛔ Interview records are deleted with the applications when the round closes
-- (ON DELETE CASCADE from hiring.rep_applications), as the privacy policy promises.

create table hiring.rep_interviews (
  application_id uuid primary key references hiring.rep_applications(id) on delete cascade,
  interviewer_id uuid references hiring.rep_reviewers(executive_id) on delete set null,
  interview_at timestamptz,
  status text not null default 'to_invite'
    check (status in ('to_invite', 'invited', 'booked', 'interviewed', 'no_show')),
  decision text not null default 'pending'
    check (decision in ('pending', 'pick', 'offer_sent', 'accepted', 'declined', 'not_selected')),
  note text not null default '' check (length(note) <= 300),
  updated_by uuid references hiring.rep_reviewers(executive_id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table hiring.rep_interviews enable row level security;
revoke all on hiring.rep_interviews from public, anon, authenticated;

-- True for an applicant the tracker shows: on the shortlist, or taken off it after
-- an interview record was made (a decline or a "not selected" stays on record).
create function private.rep_is_tracked(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from hiring.rep_shortlist where application_id = p_id)
      or exists (select 1 from hiring.rep_interviews where application_id = p_id)
$$;

-- Every reviewer's score for one applicant, for the tracker only.
create function private.rep_all_scores(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'reviewer_id', s.reviewer_id,
    'name', coalesce(e.preferred_name, e.full_name),
    'areas', s.areas, 'total', s.total, 'note', s.note
  ) order by coalesce(e.preferred_name, e.full_name)), '[]')
  from hiring.rep_scores s join os.executives e on e.id = s.reviewer_id
  where s.application_id = p_id
$$;

-- The tracker. "rows" is the shortlist with every score and the interview record;
-- "dropped" is anyone taken off it with a decision on record; "waitlist" is everyone
-- else with at least one score, best average first.
create function api.rep_tracker() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_rep_reviewer();
  return jsonb_build_object(
    'can_close_round', private.can_close_rep_round(),
    'application_count', (select count(*) from hiring.rep_applications),
    'reviewers', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'name', coalesce(e.preferred_name, e.full_name))
                       order by coalesce(e.preferred_name, e.full_name))
      from hiring.rep_reviewers r join os.executives e on e.id = r.executive_id
      where e.status = 'active'
    ), '[]'),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'name', a.name, 'year', a.year, 'program', a.program,
        'hours', a.hours, 'dates', a.dates,
        'average', (select round(avg(s.total)::numeric, 1) from hiring.rep_scores s where s.application_id = a.id),
        'scores', private.rep_all_scores(a.id),
        'interviewer_id', i.interviewer_id,
        'interviewer', (select coalesce(e.preferred_name, e.full_name) from os.executives e where e.id = i.interviewer_id),
        'interview_at', i.interview_at,
        'status', coalesce(i.status, 'to_invite'),
        'decision', coalesce(i.decision, 'pending'),
        'note', coalesce(i.note, ''),
        'updated_at', i.updated_at,
        'updated_by', (select coalesce(e.preferred_name, e.full_name) from os.executives e where e.id = i.updated_by)
      ) order by (select avg(s.total) from hiring.rep_scores s where s.application_id = a.id) desc nulls last, a.name)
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

-- One tracked applicant for their own page: every score and the interview record.
-- Refuses anyone the tracker does not show, so it cannot be used to read the
-- scores of someone still being scored blind.
create function api.rep_tracked(p_id uuid) returns jsonb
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
    'interview_at', i.interview_at,
    'status', coalesce(i.status, 'to_invite'),
    'decision', coalesce(i.decision, 'pending'),
    'note', coalesce(i.note, ''),
    'reviewers', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'name', coalesce(e.preferred_name, e.full_name))
                       order by coalesce(e.preferred_name, e.full_name))
      from hiring.rep_reviewers r join os.executives e on e.id = r.executive_id
      where e.status = 'active'
    ), '[]')
  );
end $$;

-- Saves the interview record of a shortlisted applicant. Logged without the note.
create function api.rep_set_interview(
  p_id uuid, p_interviewer uuid, p_at timestamptz, p_status text, p_decision text, p_note text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_rep_reviewer();
  if not exists (select 1 from hiring.rep_applications where id = p_id) then
    raise exception 'Not found' using errcode = 'P0404';
  end if;
  if not exists (select 1 from hiring.rep_shortlist where application_id = p_id) then
    raise exception 'Only applicants on the shortlist can be tracked.' using errcode = 'P0409';
  end if;
  if p_interviewer is not null and not exists (select 1 from hiring.rep_reviewers where executive_id = p_interviewer) then
    raise exception 'The interviewer must be one of the hiring reviewers.' using errcode = 'P0422';
  end if;
  if p_status is null or p_status not in ('to_invite', 'invited', 'booked', 'interviewed', 'no_show') then
    raise exception 'That status is not one of the choices.' using errcode = 'P0422';
  end if;
  if p_decision is null or p_decision not in ('pending', 'pick', 'offer_sent', 'accepted', 'declined', 'not_selected') then
    raise exception 'That decision is not one of the choices.' using errcode = 'P0422';
  end if;
  if length(coalesce(p_note, '')) > 300 then
    raise exception 'Keep the note to one line.' using errcode = 'P0422';
  end if;
  insert into hiring.rep_interviews (application_id, interviewer_id, interview_at, status, decision, note, updated_by, updated_at)
  values (p_id, p_interviewer, p_at, p_status, p_decision, trim(coalesce(p_note, '')), auth.uid(), now())
  on conflict (application_id) do update set
    interviewer_id = excluded.interviewer_id, interview_at = excluded.interview_at,
    status = excluded.status, decision = excluded.decision, note = excluded.note,
    updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  perform private.audit('rep.interview_updated', 'rep_application', p_id,
    jsonb_build_object('status', p_status, 'decision', p_decision));
end $$;

-- "Move up": takes one applicant off the shortlist with a decision on record
-- (declined or not selected) and puts a waitlisted applicant in their place, in one
-- step, so the list never goes over 10. Unlike api.rep_set_shortlist it does not ask
-- the caller to have scored the newcomer: scoring is over by the time this is used.
create function api.rep_promote(p_out uuid, p_in uuid, p_decision text) returns void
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
  delete from hiring.rep_shortlist where application_id = p_out;
  insert into hiring.rep_interviews (application_id, decision, updated_by, updated_at)
  values (p_out, p_decision, auth.uid(), now())
  on conflict (application_id) do update set
    decision = excluded.decision, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  insert into hiring.rep_shortlist (application_id, added_by) values (p_in, auth.uid());
  perform private.audit('rep.promoted', 'rep_application', p_in,
    jsonb_build_object('replaced', p_out, 'reason', p_decision));
end $$;

grant execute on function api.rep_tracker(), api.rep_tracked(uuid),
  api.rep_set_interview(uuid, uuid, timestamptz, text, text, text), api.rep_promote(uuid, uuid, text) to authenticated;

-- Keep this the last step of any migration that adds functions (see 20261031000900_os_finalize.sql).
revoke execute on all functions in schema api, private from public;
