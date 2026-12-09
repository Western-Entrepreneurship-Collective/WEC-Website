-- The finance permission is held by the VP Finance seat and nobody else. Migrations and the
-- seed have no signed-in person, so they may still move it. Any request from the app has one,
-- so a system administrator cannot hand it out or take it away from the permissions screen.
create function private.lock_finance_grant() returns trigger
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null and (
    (tg_op in ('INSERT', 'UPDATE') and new.permission_key = 'finance.manage')
    or (tg_op in ('UPDATE', 'DELETE') and old.permission_key = 'finance.manage')
  ) then
    raise exception 'The finance permission is set by a database migration, not from this screen' using errcode = 'P0403';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger lock_finance_grant before insert or update or delete on os.permission_grants
  for each row execute function private.lock_finance_grant();

-- Keep this the last step of any migration that adds functions.
revoke execute on all functions in schema api, private from public;
