-- Finance notices, own requests on the record, and the payback switch (20261208000300).
begin;
\ir helpers.psql
select plan(31);

create function tests.ver(k text) returns timestamptz language sql stable security definer set search_path = '' as $$
  select updated_at from os.expense_requests where id = current_setting(k)::uuid
$$;
grant execute on function tests.ver(text) to authenticated;
create function tests.notices(p_exec uuid, p_kind text, k text) returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from os.notifications where recipient_id = p_exec and kind = p_kind and entity_id = current_setting(k)::uuid
$$;
grant execute on function tests.notices(uuid, text, text) to authenticated;

-- Two approved events: one led by the VP Events, one by the VP Finance.
reset role;
insert into os.events (id, name, tier, starts_at, status, academic_year_id) values
  ('e0000000-0000-0000-0000-0000000000a1', 'Notice night', 'C', now() + interval '30 days', 'approved', private.current_year()),
  ('e0000000-0000-0000-0000-0000000000a2', 'Finance night', 'C', now() + interval '30 days', 'approved', private.current_year());
insert into os.event_leads (event_id, executive_id) values
  ('e0000000-0000-0000-0000-0000000000a1', :'vpev'), ('e0000000-0000-0000-0000-0000000000a2', :'vpfi');

-- ─── Each step tells the person who acts next ────────────────────────────────
select tests.login(:'vpev');
select set_config('n.r', api.save_expense_request(null, 'e0000000-0000-0000-0000-0000000000a1', 'Flyers', 'For the booth', 40.00)::text, true);
select is(tests.notices(:'vpfi', 'expense.requested', 'n.r'), 1, 'A new request tells the VP Finance');

select tests.login(:'vpfi');
select api.decide_expense_request(current_setting('n.r')::uuid, 'approved', 40.00, '', tests.ver('n.r'));
select is(tests.notices(:'vpev', 'expense.decided', 'n.r'), 1, 'Approving tells the person who asked');

select tests.login(:'vpev');
select api.submit_reimbursement(current_setting('n.r')::uuid, 38.50, (now() at time zone 'America/Toronto')::date, 'Paid cash, no slip', tests.ver('n.r'));
select is(tests.notices(:'vpfi', 'expense.reimbursement_submitted', 'n.r'), 1, 'Sending a reimbursement tells the VP Finance');

select tests.login(:'vpfi');
select api.decide_reimbursement(current_setting('n.r')::uuid, 'returned', 'Add the date you bought it', tests.ver('n.r'));
select is(tests.notices(:'vpev', 'expense.reimbursement_decided', 'n.r'), 1, 'Sending it back tells the person who asked');

select tests.login(:'vpev');
select api.submit_reimbursement(current_setting('n.r')::uuid, 38.50, (now() at time zone 'America/Toronto')::date, 'Paid cash, no slip', tests.ver('n.r'));
select is(tests.notices(:'vpfi', 'expense.reimbursement_submitted', 'n.r'), 2, 'Sending it again tells the VP Finance again');

select tests.login(:'vpfi');
select api.decide_reimbursement(current_setting('n.r')::uuid, 'approved', '', tests.ver('n.r'));
select is(tests.notices(:'vpev', 'expense.reimbursement_decided', 'n.r'), 2, 'Approving the reimbursement tells the person who asked');

-- ─── Paying back waits for the switch ───────────────────────────────────────
reset role;
update os.settings set value = 'false' where key = 'expense_payouts_open';
select tests.login(:'vpfi');
select throws_ok($$select api.mark_reimbursed(current_setting('n.r')::uuid, '', tests.ver('n.r'))$$, 'P0409', null, 'With paybacks switched off, nothing can be marked paid back');
select is((select status from os.expense_requests where id = current_setting('n.r')::uuid), 'reimbursement_approved', 'and the request stays approved');
reset role;
update os.settings set value = '"open"' where key = 'expense_payouts_open';
select tests.login(:'vpfi');
select throws_ok($$select api.mark_reimbursed(current_setting('n.r')::uuid, '', tests.ver('n.r'))$$, 'P0409', null, 'A value other than true typed in Settings keeps it shut');
reset role;
update os.settings set value = 'true' where key = 'expense_payouts_open';
select tests.login(:'vpfi');
select lives_ok($$select api.mark_reimbursed(current_setting('n.r')::uuid, 'e-transfer sent', tests.ver('n.r'))$$, 'Switched on, it can');
select is(tests.notices(:'vpev', 'expense.reimbursed', 'n.r'), 1, 'and being paid back tells the person who asked');

select tests.login(:'vpev');
select is((select title from api.my_notifications() where kind = 'expense.reimbursed' and entity_id = current_setting('n.r')::uuid), 'Flyers', 'The inbox names the expense and links to it');

-- ─── A request the VP Finance makes and decides themself ─────────────────────
select tests.login(:'vpfi');
select set_config('n.own', api.save_expense_request(null, 'e0000000-0000-0000-0000-0000000000a2', 'Own banner', '', 25.00)::text, true);
select is(tests.notices(:'vpfi', 'expense.requested', 'n.own'), 0, 'The VP Finance is not told about a request they made');
select lives_ok($$select api.decide_expense_request(current_setting('n.own')::uuid, 'approved', 25.00, '', tests.ver('n.own'))$$, 'The VP Finance may still approve their own request');
select is(tests.notices(:'pres', 'expense.own_request', 'n.own'), 1, 'and the President is told');
select is(tests.notices(:'vpev', 'expense.own_request', 'n.own'), 0, 'nobody else is');
select api.submit_reimbursement(current_setting('n.own')::uuid, 25.00, (now() at time zone 'America/Toronto')::date, 'Online order, emailed receipt only', tests.ver('n.own'));
select api.decide_reimbursement(current_setting('n.own')::uuid, 'approved', '', tests.ver('n.own'));
select api.mark_reimbursed(current_setting('n.own')::uuid, '', tests.ver('n.own'));
select is(tests.notices(:'pres', 'expense.own_request', 'n.own'), 3, 'Each own step tells the President: approve, approve the reimbursement, pay back');
select is(tests.notices(:'vpfi', 'expense.decided', 'n.own') + tests.notices(:'vpfi', 'expense.reimbursement_submitted', 'n.own')
  + tests.notices(:'vpfi', 'expense.reimbursement_decided', 'n.own') + tests.notices(:'vpfi', 'expense.reimbursed', 'n.own'), 0,
  'The VP Finance is told about none of their own steps');

reset role;
select is((select count(*)::int from os.audit_log where action = 'expense.own_request' and entity_id = current_setting('n.own')::uuid), 3, 'Each own step is in the audit log');
select is((select count(*)::int from os.audit_log where action = 'expense.own_request' and entity_id = current_setting('n.r')::uuid), 0, 'Steps on someone else''s request are not marked as own');
select is((select array_agg(distinct k order by k) from os.audit_log, jsonb_object_keys(changes) k where action = 'expense.own_request'), array['from', 'to'], 'and they keep only statuses, never an amount');

-- The President can open it, with its history.
select tests.login(:'pres');
select is((select count(*)::int from os.expense_requests where id = current_setting('n.own')::uuid), 1, 'The President can open the VP Finance''s own request');
select is((select count(*)::int from os.expense_history where request_id = current_setting('n.own')::uuid) >= 4, true, 'and read its history');
select is((select title from api.my_notifications() where kind = 'expense.own_request' and entity_id = current_setting('n.own')::uuid limit 1), 'Own banner', 'and the notice names it');
select is((select count(*)::int from os.expense_requests where id = current_setting('n.r')::uuid), 0, 'but not anyone else''s request');

-- Others still see none of it.
select tests.login(:'vpou');
select is((select count(*)::int from os.expense_requests where id = current_setting('n.own')::uuid), 0, 'Another VP can''t open it');

-- The President keeps it after that VP Finance leaves the seat.
reset role;
update os.executives set status = 'deactivated', deactivated_at = now() where id = :'vpfi';
select tests.login(:'pres');
select is((select count(*)::int from os.expense_requests where id = current_setting('n.own')::uuid), 1, 'The President can still open it after the VP Finance has left');
select is((select title from api.my_notifications() where kind = 'expense.own_request' and entity_id = current_setting('n.own')::uuid limit 1), 'Own banner', 'and the notice still opens');

-- ─── A President acting as VP Finance ────────────────────────────────────────
-- Granted with no one signed in, as a migration would (the app cannot hand this permission out).
reset role;
select set_config('request.jwt.claims', '{}', true);
insert into os.permission_grants (permission_key, executive_id) values ('finance.manage', :'pres');
insert into os.event_leads (event_id, executive_id) values ('e0000000-0000-0000-0000-0000000000a1', :'pres');
select tests.login(:'pres');
select set_config('n.pres', api.save_expense_request(null, 'e0000000-0000-0000-0000-0000000000a1', 'Speaker gift', '', 30.00)::text, true);
select api.decide_expense_request(current_setting('n.pres')::uuid, 'approved', 30.00, '', tests.ver('n.pres'));
select is(tests.notices(:'pres', 'expense.own_request', 'n.pres'), 0, 'A President deciding their own request is not told about it');
select is(tests.notices(:'adm', 'expense.own_request', 'n.pres'), 1, 'the system administrators are, as nobody else holds the seat');
select tests.login(:'adm');
select is((select count(*)::int from os.expense_requests where id = current_setting('n.pres')::uuid), 1, 'and they can open it');

reset role;
select * from finish();
rollback;
