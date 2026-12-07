-- Content team applications: everyone who applies through /apply/content-team
-- (src/app/api/content-applications/route.ts). Sami's order, 7 Dec 2026.
--
-- Built exactly like the First Year Rep applications (20261110000100_rep_applications.sql):
-- the hiring schema, no API key can read it, one save function only the service
-- role may call, from the route on the server.
--
-- THE RESUME IS A FILE. A PDF, 4 MB at most (Vercel refuses request bodies over
-- 4.5 MB). The route checks it is really a PDF, stores it in the PRIVATE bucket
-- hiring-resumes under content-team-2026-27/<random id>.pdf, then saves the row
-- with that path. Nobody can open a file there without the service key; reviewers
-- get a short-lived signed link.
--
-- ⛔ Applications AND their resume files are deleted when the round closes (the
-- club's privacy rule): empty this table and the folder once offers are accepted.

create table hiring.content_applications (
  id uuid primary key default gen_random_uuid(),
  round text not null default 'content-team-2026-27',
  name text not null check (length(trim(name)) between 1 and 200),
  western_email text not null check (western_email = lower(trim(western_email)) and length(western_email) between 3 and 200),
  program text not null check (length(trim(program)) between 1 and 200),
  -- src/lib/contentApplications.ts CONTENT_YEARS, exactly.
  year text not null check (year in ('1st Year', '2nd Year', '3rd Year', '4th Year', 'Graduate', 'Other')),
  about text not null check (length(trim(about)) between 1 and 8000),
  experience text not null check (length(trim(experience)) between 1 and 8000),
  tools text not null check (length(trim(tools)) between 1 and 8000),
  low_signups text not null check (length(trim(low_signups)) between 1 and 8000),
  other_clubs text not null check (length(trim(other_clubs)) between 1 and 8000),
  -- The object's name inside the hiring-resumes bucket. Never a public URL.
  resume_path text not null check (resume_path ~ '^content-team-2026-27/[0-9a-f-]{36}\.pdf$'),
  privacy_agreed_at timestamptz not null,
  submitted_at timestamptz not null default now(),
  unique (round, western_email)
);
alter table hiring.content_applications enable row level security;
revoke all on hiring.content_applications from public, anon, authenticated;

-- Private. Only PDFs, 4 MB at most. No storage policies: nothing reaches it except
-- the service key on the server.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hiring-resumes', 'hiring-resumes', false, 4194304, array['application/pdf'])
on conflict (id) do nothing;

-- Adds one application. True for a new one, false when this email already applied
-- this round (nothing changes: the first application stands, and the route deletes
-- the file it just uploaded).
create function api.service_apply_content(
  p_name text, p_western_email text, p_program text, p_year text,
  p_about text, p_experience text, p_tools text, p_low_signups text, p_other_clubs text,
  p_resume_path text
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid;
begin
  insert into hiring.content_applications (
    name, western_email, program, year,
    about, experience, tools, low_signups, other_clubs,
    resume_path, privacy_agreed_at
  ) values (
    trim(p_name), lower(trim(p_western_email)), trim(p_program), p_year,
    p_about, p_experience, p_tools, p_low_signups, p_other_clubs,
    p_resume_path, now()
  )
  on conflict (round, western_email) do nothing
  returning id into new_id;
  return new_id is not null;
end $$;
grant execute on function api.service_apply_content(text, text, text, text, text, text, text, text, text, text) to service_role;

-- Keep this the last step of any migration that adds functions (see 20261031000900_os_finalize.sql).
revoke execute on all functions in schema api, private from public;
