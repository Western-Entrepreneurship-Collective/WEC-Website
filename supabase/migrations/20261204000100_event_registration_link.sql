-- An event can carry a public registration link, and /links shows the next one.
--
-- WHY A SEPARATE ACTION, NOT A FIELD IN save_event
-- save_event only edits drafts. A registration form is usually made AFTER the
-- President approves, so the link has to be settable on an approved event too.
-- set_event_registration_link is that one narrow door: it changes this column
-- and nothing else, and it writes an audit row.
--
-- WHAT THE PUBLIC SEES
-- service_next_public_event returns four fields of ONE event: name, start,
-- place and the link. Only approved or in-progress events, only ones that have
-- a link, only ones that have not ended. It is service-role only; the /links
-- page calls it on the server. Nothing about people leaves the database.

alter table os.events add column if not exists registration_url text
  check (registration_url is null or (registration_url ~ '^https://[^\s]+$' and length(registration_url) <= 500));

create function api.set_event_registration_link(p_event uuid, p_url text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  e record;
  v text := nullif(trim(coalesce(p_url, '')), '');
begin
  perform private.require_active();
  select * into e from os.events where id = p_event for update;
  if not found or private.can_read_event(p_event) is not true then perform private.not_found(); end if;
  if private.has_perm('event.edit') is not true and e.submitted_by is distinct from auth.uid() then
    raise exception 'You do not have permission for that' using errcode = 'P0403';
  end if;
  if e.status in ('rejected', 'archived') then
    raise exception 'This event is closed' using errcode = 'P0409';
  end if;
  if v is not null and (v !~ '^https://[^\s]+$' or length(v) > 500) then
    raise exception 'The link must start with https://' using errcode = 'P0422';
  end if;
  update os.events set registration_url = v where id = p_event;
  perform private.audit('event.registration_link', 'event', p_event);
end;
$$;

create function api.service_next_public_event() returns table (name text, starts_at timestamptz, location text, registration_url text)
language sql stable security definer set search_path = '' as $$
  select e.name, e.starts_at, e.location, e.registration_url
  from os.events e
  where e.status in ('approved', 'in_progress')
    and e.registration_url is not null
    and coalesce(e.ends_at, e.starts_at + interval '4 hours') > now()
  order by e.starts_at
  limit 1;
$$;

revoke execute on function api.set_event_registration_link(uuid, text), api.service_next_public_event() from public, anon;
grant execute on function api.set_event_registration_link(uuid, text) to authenticated;
grant execute on function api.service_next_public_event() to service_role;
revoke execute on function api.service_next_public_event() from authenticated;
