-- Content team hiring, the review side, in WEC OS (/os/content-hiring).
--
-- The VP Content seat reviews the applications from 20261207000100: a status, a
-- rating, private notes and the interview time (she books with her own Calendly;
-- WEC OS only records the time). She reads each resume in a viewer: the page
-- asks api.content_resume_path as her, and only then does the server sign a
-- one-minute link.
--
-- She can also stop new applications (os.settings content_applications_open,
-- on top of the WEC_CONTENT_APPLICATIONS switch in Vercel, so either one closes
-- the form) and close the round, which deletes every application and returns the
-- resume paths for the server to delete from storage, as the privacy policy says.
--
-- Access is the permission content_hiring.review, granted to the VP Content SEAT,
-- so it passes to the next VP Content with the job. Admin > Permissions can grant
-- it to more seats or people. private.has_perm has no admin bypass, on purpose.

alter table hiring.content_applications
  add column status text not null default 'new' check (status in
    ('new', 'reviewing', 'interview_booked', 'interviewed', 'offer_sent', 'accepted', 'declined', 'not_selected')),
  add column rating smallint check (rating between 1 and 5),
  add column notes text not null default '' check (char_length(notes) <= 2000),
  add column interview_at timestamptz,
  add column reviewed_by uuid references os.executives(id) on delete set null,
  add column reviewed_at timestamptz;

insert into os.permissions (key, action, description) values
  ('content_hiring.review', 'approve',
   'Review Content team applications and resumes, open or close the form, and delete the round');

-- Granted to exactly one seat. If the title ever differs, fail loudly instead of
-- quietly giving the permission to nobody (or to two seats).
do $$
declare n integer;
begin
  insert into os.permission_grants (permission_key, position_id)
  select 'content_hiring.review', id from os.positions where title = 'VP Content';
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'Expected one VP Content position, found %', n;
  end if;
end $$;

insert into os.settings (key, value, description) values
  ('content_applications_open', 'true'::jsonb,
   'Content team form accepts applications. Set from /os/content-hiring by the VP Content seat. WEC_CONTENT_APPLICATIONS must also be on.');

create function private.require_content_reviewer() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.has_perm('content_hiring.review') is not true then
    raise exception 'Not found' using errcode = 'P0404';
  end if;
end $$;

create function private.content_open() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::boolean from os.settings where key = 'content_applications_open'), true)
$$;

-- The list: short fields only. The long answers and the resume stay on each
-- applicant's own page.
create function api.content_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_content_reviewer();
  return jsonb_build_object(
    'open', private.content_open(),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'program', c.program, 'year', c.year,
        'submitted_at', c.submitted_at, 'status', c.status, 'rating', c.rating,
        'interview_at', c.interview_at, 'other_clubs', c.other_clubs
      ) order by c.submitted_at, c.id)
      from hiring.content_applications c
      where c.round = 'content-team-2026-27'
    ), '[]')
  );
end $$;

-- One application in full, with the previous and next applicant by date. The
-- resume path is not in here: only api.content_resume_path gives it out.
create function api.content_get(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c hiring.content_applications;
begin
  perform private.require_content_reviewer();
  select * into c from hiring.content_applications where id = p_id;
  if not found then raise exception 'Not found' using errcode = 'P0404'; end if;
  return jsonb_build_object(
    'application', jsonb_build_object(
      'id', c.id, 'name', c.name, 'western_email', c.western_email, 'program', c.program, 'year', c.year,
      'about', c.about, 'experience', c.experience, 'tools', c.tools, 'low_signups', c.low_signups,
      'other_clubs', c.other_clubs, 'submitted_at', c.submitted_at,
      'status', c.status, 'rating', c.rating, 'notes', c.notes, 'interview_at', c.interview_at,
      'reviewed_at', c.reviewed_at,
      'reviewed_by', (select coalesce(e.preferred_name, e.full_name) from os.executives e where e.id = c.reviewed_by)
    ),
    'prev_id', (select x.id from hiring.content_applications x where x.round = c.round
                and (x.submitted_at, x.id) < (c.submitted_at, c.id) order by x.submitted_at desc, x.id desc limit 1),
    'next_id', (select x.id from hiring.content_applications x where x.round = c.round
                and (x.submitted_at, x.id) > (c.submitted_at, c.id) order by x.submitted_at, x.id limit 1)
  );
end $$;

-- Volatile, not stable: every opening of a resume is recorded.
create function api.content_resume_path(p_id uuid) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  p text;
begin
  perform private.require_content_reviewer();
  select resume_path into p from hiring.content_applications where id = p_id;
  if p is null then raise exception 'Not found' using errcode = 'P0404'; end if;
  perform private.audit('content_hiring.resume_viewed', 'content_application', p_id);
  return p;
end $$;

-- Saves the whole review at once (the form always sends every field). The audit
-- log records the status and rating, never the notes.
create function api.content_set_review(p_id uuid, p_status text, p_rating smallint, p_notes text, p_interview_at timestamptz)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_content_reviewer();
  update hiring.content_applications
     set status = p_status, rating = p_rating, notes = coalesce(trim(p_notes), ''),
         interview_at = p_interview_at, reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_id;
  if not found then raise exception 'Not found' using errcode = 'P0404'; end if;
  perform private.audit('content_hiring.reviewed', 'content_application', p_id,
    jsonb_build_object('status', p_status, 'rating', p_rating));
end $$;

create function api.content_set_open(p_open boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_content_reviewer();
  if p_open is null then raise exception 'Say open or closed' using errcode = '22023'; end if;
  update os.settings set value = to_jsonb(p_open), updated_by = auth.uid(), updated_at = now()
   where key = 'content_applications_open';
  perform private.audit('content_hiring.form_' || case when p_open then 'opened' else 'closed' end, 'setting', null);
end $$;

-- Deletes every application of the round, closes the form, and returns the resume
-- paths, so the server can delete the files from storage straight after. Cannot be undone; the
-- page asks for a typed DELETE and a confirmation first.
create function api.content_close_round() returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  paths text[];
begin
  perform private.require_content_reviewer();
  with gone as (
    delete from hiring.content_applications where round = 'content-team-2026-27' returning resume_path
  ) select coalesce(array_agg(resume_path), '{}') into paths from gone;
  -- The round is over, so the form closes too (and with it the tab, see content_nav).
  update os.settings set value = 'false'::jsonb, updated_by = auth.uid(), updated_at = now()
   where key = 'content_applications_open';
  perform private.audit('content_hiring.round_closed', 'content_application', null,
    jsonb_build_object('deleted', cardinality(paths)));
  return paths;
end $$;

-- For the nav: true shows the Content hiring tab. It goes away once the round is
-- over (form closed in WEC OS and no applications left), and comes back when the
-- form is reopened. The page itself stays reachable from the profile menu.
create function api.content_nav() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.has_perm('content_hiring.review'), false)
     and (private.content_open() or exists (select 1 from hiring.content_applications where round = 'content-team-2026-27'))
$$;

-- For the public form, /apply and /links (service role): is the form open in WEC OS?
create function api.service_content_open() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.content_open()
$$;

grant execute on function api.content_list(), api.content_get(uuid), api.content_resume_path(uuid),
  api.content_set_review(uuid, text, smallint, text, timestamptz), api.content_set_open(boolean),
  api.content_close_round(), api.content_nav() to authenticated;
grant execute on function api.service_content_open() to service_role;

-- Keep this the last step of any migration that adds functions (see 20261031000900_os_finalize.sql).
revoke execute on all functions in schema api, private from public;
