-- Finance: who may ask for money, the road from a request to being paid back, what each
-- person sees, the numbers per event, and what the audit log keeps (never an amount).
begin;
\ir helpers.psql
select plan(184);

-- The version of a request a page would hold, for the optimistic-concurrency check.
create function tests.ver(k text) returns timestamptz language sql stable security definer set search_path = '' as $$
  select updated_at from os.expense_requests where id = current_setting(k)::uuid
$$;
grant execute on function tests.ver(text) to authenticated;

-- An approved event led by the VP Events, and a draft one.
select tests.login(:'vpev');
select set_config('t.e', api.save_event(null, jsonb_build_object('name','Pitch night','tier','B','starts_at',(now() + interval '60 days')::text,'estimated_budget','750.50'), array[:'vpev'::uuid], '{}')::text, true);
select set_config('t.draft', api.save_event(null, jsonb_build_object('name','Draft night','tier','B','starts_at',(now() + interval '90 days')::text), array[:'vpev'::uuid], '{}')::text, true);
select api.submit_event(current_setting('t.e')::uuid);
select tests.login(:'pres');
select api.decide_event(current_setting('t.e')::uuid, 'approved');

-- Teams on the event: one person on a project, one holding a task, and a former lead.
reset role;
insert into os.projects (id, kind, event_id, owning_department_id, name, status) values
  ('b0000000-0000-0000-0000-0000000000f1', 'EVENT', current_setting('t.e')::uuid, tests.dept('content'), 'Pitch night content', 'active');
insert into os.project_participants (project_id, executive_id) values ('b0000000-0000-0000-0000-0000000000f1', :'dirco');
insert into os.tasks (id, project_id, title, requesting_department_id, responsible_department_id, assigned_by, assigned_to, status, visibility) values
  ('c0000000-0000-0000-0000-0000000000f1', 'b0000000-0000-0000-0000-0000000000f1', 'Sign the speakers', tests.dept('content'), tests.dept('content'), :'dirco', :'cdou', 'todo', 'project');
insert into os.event_leads (event_id, executive_id) values (current_setting('t.e')::uuid, :'frm');
insert into os.events (id, name, tier, starts_at, status, archived_at, academic_year_id) values
  ('e0000000-0000-0000-0000-0000000000f1', 'Old night', 'C', now() - interval '400 days', 'archived', now(), private.current_year());

-- ─── Who may ask ────────────────────────────────────────────────────────────
select tests.login(:'vpev');
select lives_ok($$select set_config('t.r1', api.save_expense_request(null, current_setting('t.e')::uuid, 'Posters', 'Print 40 posters', 100.00)::text, true)$$, 'An event lead can ask for an expense');
select tests.login(:'dirco');
select lives_ok($$select set_config('t.r2', api.save_expense_request(null, current_setting('t.e')::uuid, 'Banner', 'Stage banner', 50.00)::text, true)$$, 'Someone on one of the event''s projects can');
select tests.login(:'cdou');
select lives_ok($$select set_config('t.r3', api.save_expense_request(null, current_setting('t.e')::uuid, 'Markers', '', 20.00)::text, true)$$, 'Someone holding one of its tasks can');
select tests.login(:'vpou');
select throws_ok($$select api.save_expense_request(null, current_setting('t.e')::uuid, 'Snacks', '', 10.00)$$, 'P0403', null, 'Someone not on the event can''t');
select tests.login(:'pres');
select throws_ok($$select api.save_expense_request(null, current_setting('t.e')::uuid, 'Snacks', '', 10.00)$$, 'P0403', null, 'The President isn''t on the event either, so can''t');
select tests.login(:'frm');
select throws_ok($$select api.save_expense_request(null, current_setting('t.e')::uuid, 'Snacks', '', 10.00)$$, 'P0401', null, 'A deactivated account can''t');
select tests.login(:'vpev');
select throws_ok($$select api.save_expense_request(null, current_setting('t.draft')::uuid, 'Snacks', '', 10.00)$$, 'P0409', null, 'An event that isn''t approved yet takes no requests');
select throws_ok($$select api.save_expense_request(null, current_setting('t.e')::uuid, 'Snacks', '', 10.001)$$, 'P0422', null, 'More than two decimals is refused');
select throws_ok($$select api.save_expense_request(null, current_setting('t.e')::uuid, 'Snacks', '', 0)$$, 'P0422', null, 'so is nothing');
select throws_ok($$select api.save_expense_request(null, current_setting('t.e')::uuid, 'Snacks', '', -5)$$, 'P0422', null, 'or less');
select throws_ok($$select api.save_expense_request(null, current_setting('t.e')::uuid, 'Snacks', '', null)$$, 'P0422', null, 'or no amount');
select throws_ok($$select api.save_expense_request(null, current_setting('t.e')::uuid, '   ', '', 10.00)$$, 'P0422', null, 'and an item with no name');
select is((select count(*)::int from api.my_expense_events() where id = current_setting('t.e')::uuid), 1, 'The form lists the event');
select is((select count(*)::int from api.my_expense_events() where id = current_setting('t.draft')::uuid), 0, 'but not the draft');
select tests.login(:'vpou');
select is((select count(*)::int from api.my_expense_events()), 0, 'Someone on no event gets an empty list');
select tests.login(:'vpev');
select throws_ok($$insert into os.expense_requests (event_id, requester_id, item, estimated_amount) values (current_setting('t.e')::uuid, auth.uid(), 'x', 1)$$, '42501', null, 'Nothing writes to the table directly');

-- Editing: the requester, while it waits.
select tests.login(:'dirco');
select throws_ok($$select api.save_expense_request(current_setting('t.r2')::uuid, null, 'Banner', 'Stage banner', 55.50, now() - interval '1 hour')$$, 'P0409', null, 'An edit from a stale page is refused');
select lives_ok($$select api.save_expense_request(current_setting('t.r2')::uuid, null, 'Banner', 'Stage banner, bigger', 55.50, tests.ver('t.r2'))$$, 'The requester edits while it waits');
select tests.login(:'vpev');
select throws_ok($$select api.save_expense_request(current_setting('t.r2')::uuid, null, 'Banner', '', 1.00)$$, 'P0404', null, 'An event lead who isn''t VP Finance can''t read, so can''t edit, someone else''s request');
select tests.login(:'vpfi');
select throws_ok($$select api.save_expense_request(current_setting('t.r2')::uuid, null, 'Banner', '', 1.00)$$, 'P0403', null, 'and neither can the VP Finance, who can read it');

-- ─── Who decides ────────────────────────────────────────────────────────────
select tests.login(:'vpev');
select throws_ok($$select api.decide_expense_request(current_setting('t.r1')::uuid, 'approved', 90.00, '', tests.ver('t.r1'))$$, 'P0403', null, 'An event lead can''t approve');
select throws_ok($$select api.set_event_budget(current_setting('t.e')::uuid, 1000.00, '')$$, 'P0403', null, 'or set a budget');
select throws_ok($$select api.mark_reimbursed(current_setting('t.r1')::uuid, '', tests.ver('t.r1'))$$, 'P0403', null, 'or mark something paid back');
select throws_ok($$select api.decide_reimbursement(current_setting('t.r1')::uuid, 'approved', '', tests.ver('t.r1'))$$, 'P0403', null, 'or decide a reimbursement');
select throws_ok($$select * from api.finance_overview()$$, 'P0403', null, 'or open the overview');

select tests.login(:'vpfi');
select throws_ok($$select api.decide_expense_request(current_setting('t.r1')::uuid, 'approved', 90.00, '', null)$$, 'P0422', null, 'A decision without the version of the page is refused');
select throws_ok($$select api.decide_expense_request(current_setting('t.r1')::uuid, 'approved', null, '', tests.ver('t.r1'))$$, 'P0422', null, 'An approval must name its amount');
select throws_ok($$select api.decide_expense_request(current_setting('t.r1')::uuid, 'approved', 90.001, '', tests.ver('t.r1'))$$, 'P0422', null, 'in dollars and cents');
select throws_ok($$select api.decide_expense_request(current_setting('t.r1')::uuid, 'approved', 0, '', tests.ver('t.r1'))$$, 'P0422', null, 'and not zero');
select throws_ok($$select api.decide_expense_request(current_setting('t.r1')::uuid, 'rejected', null, '  ', tests.ver('t.r1'))$$, 'P0422', null, 'A rejection needs a reason');
select throws_ok($$select api.decide_expense_request(current_setting('t.r1')::uuid, 'approved', 90.00, '', now() - interval '1 hour')$$, 'P0409', null, 'A decision from a stale page is refused');
select throws_ok($$select api.decide_expense_request(current_setting('t.r1')::uuid, 'maybe', 90.00, '', tests.ver('t.r1'))$$, 'P0422', null, 'and so is something that isn''t approve or reject');
select lives_ok($$select api.decide_expense_request(current_setting('t.r1')::uuid, 'approved', 90.00, 'Within the poster budget', tests.ver('t.r1'))$$, 'The VP Finance approves, for an amount of their choosing');
select is((select status || ' ' || approved_amount::text from os.expense_requests where id = current_setting('t.r1')::uuid), 'approved 90.00', 'and the approved amount is what they typed');
select throws_ok($$select api.decide_expense_request(current_setting('t.r1')::uuid, 'approved', 90.00, '', tests.ver('t.r1'))$$, 'P0409', null, 'A request is decided once');
select lives_ok($$select api.decide_expense_request(current_setting('t.r3')::uuid, 'rejected', null, 'Use what we have', tests.ver('t.r3'))$$, 'They reject one with a reason');
select tests.login(:'cdou');
select throws_ok($$select api.withdraw_expense_request(current_setting('t.r3')::uuid)$$, 'P0409', null, 'A rejected request can''t be withdrawn');
select throws_ok($$select api.save_expense_request(current_setting('t.r3')::uuid, null, 'Markers', '', 5.00)$$, 'P0409', null, 'or edited');

-- More requests, to walk each road.
select tests.login(:'vpev');
select lives_ok($$select set_config('t.r4', api.save_expense_request(null, current_setting('t.e')::uuid, 'Tape', '', 40.00)::text, true)$$, 'Four more requests: one to withdraw');
select set_config('t.r5', api.save_expense_request(null, current_setting('t.e')::uuid, 'Table cloths', '', 30.00)::text, true);
select set_config('t.r6', api.save_expense_request(null, current_setting('t.e')::uuid, 'Lanyards', '', 10.00)::text, true);
select set_config('t.r7', api.save_expense_request(null, current_setting('t.e')::uuid, 'Name tags', '', 25.00)::text, true);
select tests.login(:'vpfi');
select api.decide_expense_request(current_setting('t.r4')::uuid, 'approved', 40.00, '', tests.ver('t.r4'));
select api.decide_expense_request(current_setting('t.r5')::uuid, 'approved', 30.00, '', tests.ver('t.r5'));
select api.decide_expense_request(current_setting('t.r6')::uuid, 'approved', 10.00, '', tests.ver('t.r6'));
select api.decide_expense_request(current_setting('t.r7')::uuid, 'approved', 20.00, 'Less than asked', tests.ver('t.r7'));
select tests.login(:'vpev');
select lives_ok($$select api.withdraw_expense_request(current_setting('t.r4')::uuid)$$, 'An approved request can be withdrawn before the money is spent');
select throws_ok($$select api.withdraw_expense_request(current_setting('t.r4')::uuid)$$, 'P0409', null, 'but only once');
select tests.login(:'dirco');
select throws_ok($$select api.withdraw_expense_request(current_setting('t.r5')::uuid)$$, 'P0404', null, 'Nobody else can withdraw yours, or even see it');
select tests.login(:'vpev');
select throws_ok($$select api.submit_reimbursement(current_setting('t.r2')::uuid, 55.50, (now() at time zone 'America/Toronto')::date, 'No receipt')$$, 'P0404', null, 'A reimbursement for someone else''s request is refused, even for an event lead');
select tests.login(:'dirco');
select throws_ok($$select api.submit_reimbursement(current_setting('t.r2')::uuid, 55.50, (now() at time zone 'America/Toronto')::date, 'No receipt')$$, 'P0409', null, 'and one for a request nobody has approved');
select tests.login(:'vpfi');
select throws_ok($$select api.decide_reimbursement(current_setting('t.r2')::uuid, 'approved', '', tests.ver('t.r2'))$$, 'P0409', null, 'There is nothing to approve before it is submitted');
select throws_ok($$select api.mark_reimbursed(current_setting('t.r1')::uuid, '', tests.ver('t.r1'))$$, 'P0409', null, 'and nothing to mark paid');

-- ─── Receipts ───────────────────────────────────────────────────────────────
select tests.login(:'vpev');
select throws_ok($$select api.submit_reimbursement(current_setting('t.r5')::uuid, 32.00, (now() at time zone 'America/Toronto')::date, null)$$, 'P0422', 'Add the receipt, or say why there isn''t one.', 'No receipt and no reason is refused');
select throws_ok($$select api.submit_reimbursement(current_setting('t.r5')::uuid, 32.00, (now() at time zone 'America/Toronto')::date, '   ')$$, 'P0422', null, 'and so is a blank reason');
select throws_ok($$select api.submit_reimbursement(current_setting('t.r5')::uuid, 32.001, (now() at time zone 'America/Toronto')::date, 'Paid cash')$$, 'P0422', null, 'More than two decimals is refused here too');
select throws_ok($$select api.submit_reimbursement(current_setting('t.r5')::uuid, 0, (now() at time zone 'America/Toronto')::date, 'Paid cash')$$, 'P0422', null, 'as is nothing');
select throws_ok($$select api.submit_reimbursement(current_setting('t.r5')::uuid, 32.00, (now() at time zone 'America/Toronto')::date + 2, 'Paid cash')$$, 'P0422', null, 'A purchase in the future is refused');
select throws_ok($$select api.submit_reimbursement(current_setting('t.r5')::uuid, 32.00, null, 'Paid cash')$$, 'P0422', null, 'and so is no date');

select tests.login(:'vpfi');
select throws_ok($$select * from api.prepare_attachment('expense', current_setting('t.r1')::uuid, 'receipt.pdf', 'application/pdf', 1000)$$, 'P0403', null, 'The VP Finance can read a request but can''t add its receipts');
select tests.login(:'dirco');
select throws_ok($$select * from api.prepare_attachment('expense', current_setting('t.r1')::uuid, 'receipt.pdf', 'application/pdf', 1000)$$, 'P0404', null, 'Someone who can''t read it gets nothing');
select tests.login(:'vpev');
select throws_ok($$select * from api.prepare_attachment('invoice', current_setting('t.r1')::uuid, 'receipt.pdf', 'application/pdf', 1000)$$, 'P0404', null, 'An unknown kind of record takes no files');
select throws_ok($$select * from api.prepare_attachment('expense', current_setting('t.r2')::uuid, 'receipt.pdf', 'application/pdf', 1000)$$, 'P0404', null, 'nor does a request that isn''t yours, even for an event lead');
select throws_ok($$select * from api.prepare_attachment('expense', current_setting('t.r7')::uuid, 'receipt.exe', 'application/x-msdownload', 1000)$$, 'P0422', null, 'The file type rules still apply');
select lives_ok($$select set_config('t.a7', (select attachment_id::text from api.prepare_attachment('expense', current_setting('t.r7')::uuid, 'unsent.pdf', 'application/pdf', 1000)), true)$$, 'A receipt can be prepared and never uploaded');
select throws_ok($$select api.submit_reimbursement(current_setting('t.r7')::uuid, 20.00, (now() at time zone 'America/Toronto')::date, null)$$, 'P0422', 'Add the receipt, or say why there isn''t one.', 'but a receipt that was never confirmed doesn''t count, so no reason is still refused');
select lives_ok($$select set_config('t.a1', (select attachment_id::text from api.prepare_attachment('expense', current_setting('t.r1')::uuid, 'receipt.pdf', 'application/pdf', 1000)), true)$$, 'The requester prepares a receipt while the request is approved');
select set_config('t.a2', (select attachment_id::text from api.prepare_attachment('expense', current_setting('t.r1')::uuid, 'second.pdf', 'application/pdf', 1000)), true);
reset role;
insert into storage.objects (bucket_id, name) select 'os-attachments', storage_path from os.attachments where id in (current_setting('t.a1')::uuid);
select tests.login(:'vpev');
select lives_ok($$select api.confirm_attachment(current_setting('t.a1')::uuid)$$, 'and confirms it');
select is((select count(*)::int from os.attachments where id = current_setting('t.a1')::uuid and entity_type = 'expense' and confirmed_at is not null), 1, 'The receipt is stored against the request');

select lives_ok($$select api.submit_reimbursement(current_setting('t.r1')::uuid, 85.25, (now() at time zone 'America/Toronto')::date, null)$$, 'A receipt alone is enough to submit');
select is((select receipt_missing_reason is null and status = 'reimbursement_submitted' and actual_amount = 85.25 from os.expense_requests where id = current_setting('t.r1')::uuid), true, 'and it records no missing receipt');
reset role;
insert into storage.objects (bucket_id, name) select 'os-attachments', storage_path from os.attachments where id = current_setting('t.a2')::uuid;
select tests.login(:'vpev');
select throws_ok($$select api.confirm_attachment(current_setting('t.a2')::uuid)$$, 'P0409', null, 'Once submitted, a receipt can''t be confirmed');
select throws_ok($$select * from api.prepare_attachment('expense', current_setting('t.r1')::uuid, 'late.pdf', 'application/pdf', 1000)$$, 'P0409', null, 'or prepared');
select throws_ok($$select api.remove_expense_receipt(current_setting('t.a1')::uuid)$$, 'P0409', null, 'or removed');
select tests.login(:'vpfi');
select throws_ok($$select api.remove_expense_receipt(current_setting('t.a1')::uuid)$$, 'P0403', null, 'and not by the VP Finance');

select tests.login(:'vpev');
select lives_ok($$select api.submit_reimbursement(current_setting('t.r5')::uuid, 32.00, (now() at time zone 'America/Toronto')::date, 'Paid cash at the market')$$, 'A reason alone is enough to submit');
select is((select receipt_missing_reason from os.expense_requests where id = current_setting('t.r5')::uuid), 'Paid cash at the market', 'and it is kept for the reviewer');
select lives_ok($$select api.submit_reimbursement(current_setting('t.r6')::uuid, 12.00, (now() at time zone 'America/Toronto')::date - 3, 'Supplier sent none')$$, 'Another goes in with a reason');
select throws_ok($$select api.withdraw_expense_request(current_setting('t.r5')::uuid)$$, 'P0409', null, 'A submitted reimbursement can''t be withdrawn');
select throws_ok($$select api.save_expense_request(current_setting('t.r5')::uuid, null, 'x', '', 1.00)$$, 'P0409', null, 'or edited');

-- ─── Reviewing a reimbursement ──────────────────────────────────────────────
select tests.login(:'vpfi');
select throws_ok($$select api.decide_reimbursement(current_setting('t.r5')::uuid, 'returned', 'Need the till slip', null)$$, 'P0422', null, 'A review without the version of the page is refused');
select throws_ok($$select api.decide_reimbursement(current_setting('t.r5')::uuid, 'returned', '', tests.ver('t.r5'))$$, 'P0422', null, 'Sending it back needs a note');
select throws_ok($$select api.decide_reimbursement(current_setting('t.r5')::uuid, 'rejected', '', tests.ver('t.r5'))$$, 'P0422', null, 'and so does rejecting');
select throws_ok($$select api.decide_reimbursement(current_setting('t.r5')::uuid, 'approved', '', now() - interval '1 hour')$$, 'P0409', null, 'A stale page is refused');
select lives_ok($$select api.decide_reimbursement(current_setting('t.r5')::uuid, 'returned', 'Need the till slip', tests.ver('t.r5'))$$, 'The VP Finance sends one back');
select lives_ok($$select api.decide_reimbursement(current_setting('t.r6')::uuid, 'returned', 'Wrong date', tests.ver('t.r6'))$$, 'and another');
select is((select status from os.expense_requests where id = current_setting('t.r5')::uuid), 'reimbursement_returned', 'It waits with the requester');
select throws_ok($$select api.mark_reimbursed(current_setting('t.r5')::uuid, '', tests.ver('t.r5'))$$, 'P0409', null, 'and can''t be paid until it comes back');
select throws_ok($$select api.decide_reimbursement(current_setting('t.r6')::uuid, 'approved', '', tests.ver('t.r6'))$$, 'P0409', null, 'or approved while it is with the requester');
select throws_ok($$select api.decide_reimbursement(current_setting('t.r6')::uuid, 'rejected', 'No', tests.ver('t.r6'))$$, 'P0409', null, 'or rejected');

select tests.login(:'vpev');
select throws_ok($$select api.withdraw_expense_request(current_setting('t.r5')::uuid)$$, 'P0409', null, 'A returned reimbursement can''t be withdrawn, only fixed and sent again');
select lives_ok($$select set_config('t.a3', (select attachment_id::text from api.prepare_attachment('expense', current_setting('t.r6')::uuid, 'slip.pdf', 'application/pdf', 1000)), true)$$, 'but receipts can be added to it');
reset role;
select set_config('t.a3path', storage_path, true) from os.attachments where id = current_setting('t.a3')::uuid;
insert into storage.objects (bucket_id, name) values ('os-attachments', current_setting('t.a3path'));
select tests.login(:'vpev');
select lives_ok($$select api.confirm_attachment(current_setting('t.a3')::uuid)$$, 'and confirmed');
select is(api.remove_expense_receipt(current_setting('t.a3')::uuid), current_setting('t.a3path'), 'The requester removes it, and gets the file''s path back to delete it from storage');
select is((select count(*)::int from os.attachments where id = current_setting('t.a3')::uuid), 0, 'and the receipt is gone');
select throws_ok($$select api.submit_reimbursement(current_setting('t.r6')::uuid, 12.00, (now() at time zone 'America/Toronto')::date - 3, null)$$, 'P0422', 'Add the receipt, or say why there isn''t one.', 'With the only receipt removed, sending it again needs a reason');
select is((select status from os.expense_requests where id = current_setting('t.r6')::uuid), 'reimbursement_returned', 'and it stays with the requester');
select lives_ok($$select api.submit_reimbursement(current_setting('t.r5')::uuid, 31.00, (now() at time zone 'America/Toronto')::date, 'Till slip lost, paid cash')$$, 'and it can be sent again');
select tests.login(:'vpfi');
select lives_ok($$select api.decide_reimbursement(current_setting('t.r5')::uuid, 'rejected', 'Not something we reimburse', tests.ver('t.r5'))$$, 'The VP Finance rejects it');
select tests.login(:'vpev');
select throws_ok($$select api.submit_reimbursement(current_setting('t.r5')::uuid, 31.00, (now() at time zone 'America/Toronto')::date, 'Again')$$, 'P0409', null, 'A rejected reimbursement is final');

select tests.login(:'vpfi');
select lives_ok($$select api.decide_reimbursement(current_setting('t.r1')::uuid, 'approved', 'Receipt matches', tests.ver('t.r1'))$$, 'They approve the one with a receipt');
select throws_ok($$select api.mark_reimbursed(current_setting('t.r1')::uuid, 'e-transfer sent', null)$$, 'P0422', null, 'Paying back needs the version of the page');
select lives_ok($$select api.mark_reimbursed(current_setting('t.r1')::uuid, 'e-transfer sent', tests.ver('t.r1'))$$, 'and mark it paid back');
select is((select status = 'reimbursed' and paid_by = :'vpfi'::uuid and paid_at is not null from os.expense_requests where id = current_setting('t.r1')::uuid), true, 'who paid and when is recorded');
select throws_ok($$select api.mark_reimbursed(current_setting('t.r1')::uuid, 'again', tests.ver('t.r1'))$$, 'P0409', null, 'A request is paid back once');
select tests.login(:'vpev');
select throws_ok($$select api.withdraw_expense_request(current_setting('t.r1')::uuid)$$, 'P0409', null, 'Nothing moves after that');

-- ─── The numbers ────────────────────────────────────────────────────────────
select tests.login(:'vpfi');
select is((select count(*)::int from api.finance_overview() where event_id = current_setting('t.e')::uuid and budget is null and remaining is null), 1, 'Before a budget, remaining is unknown');
select lives_ok($$select api.set_event_budget(current_setting('t.e')::uuid, 0, '')$$, 'A budget of zero is allowed');
select throws_ok($$select api.set_event_budget(current_setting('t.e')::uuid, -1, '')$$, 'P0422', null, 'A negative one is not');
select throws_ok($$select api.set_event_budget(current_setting('t.e')::uuid, 10.001, '')$$, 'P0422', null, 'nor more than two decimals');
select throws_ok($$select api.set_event_budget('e0000000-0000-0000-0000-0000000000f1', 100, '')$$, 'P0409', null, 'An archived event takes no budget');
select throws_ok($$select api.set_event_budget('e0000000-0000-0000-0000-0000000000ff', 100, '')$$, 'P0404', null, 'and an event that doesn''t exist none');
select lives_ok($$select api.set_event_budget(current_setting('t.e')::uuid, 1000.00, 'Venue is covered by the faculty')$$, 'The VP Finance sets the budget, replacing the old one');
select is((select count(*)::int from os.event_budgets where event_id = current_setting('t.e')::uuid), 1, 'one per event');
select is((select row(budget, estimated_budget, pending, approved, spent, paid_back, remaining)::text from api.event_finance(current_setting('t.e')::uuid)),
  '(1000.00,750.50,55.50,120.00,95.25,85.25,884.75)', 'The event''s numbers add up: pending, approved (cumulative), spent and paid back (never more than approved per request), and remaining after what is committed');
select is((select row(budget, pending, approved, spent, paid_back, remaining)::text from api.finance_overview() where event_id = current_setting('t.e')::uuid),
  '(1000.00,55.50,120.00,95.25,85.25,884.75)', 'The overview shows the same');
select is((select count(*)::int from api.finance_overview(gen_random_uuid())), 0, 'The overview takes a year');
select is((select count(*)::int from api.finance_overview() where event_id = 'e0000000-0000-0000-0000-0000000000f1'), 1, 'and lists every event of it');
select is((select count(*)::int from api.finance_overview() where event_id = current_setting('t.draft')::uuid), 0, 'but not a draft event by someone else, which the VP Finance can''t read');
select throws_ok($$select api.set_event_budget(current_setting('t.draft')::uuid, 100, '')$$, 'P0404', null, 'and setting its budget is not found');
select throws_ok($$select * from api.event_finance(current_setting('t.draft')::uuid)$$, 'P0404', null, 'and neither are its numbers');

-- ─── Who sees what ──────────────────────────────────────────────────────────
reset role;
insert into os.expense_requests (id, event_id, requester_id, item, estimated_amount)
  values ('d0000000-0000-0000-0000-0000000000f1', current_setting('t.e')::uuid, :'frm', 'Old request', 5.00);
insert into os.expense_history (request_id, action, actor_id) values ('d0000000-0000-0000-0000-0000000000f1', 'requested', :'frm');
insert into os.attachments (id, entity_type, entity_id, storage_path, file_name, content_type, size_bytes, uploaded_by, confirmed_at) values
  ('f0000000-0000-0000-0000-0000000000f1', 'expense', current_setting('t.r2')::uuid, 'expense/x/f1/r2.pdf', 'r2.pdf', 'application/pdf', 10, :'dirco', now());

select tests.login(:'dirco');
select is((select count(*)::int from os.expense_requests), 1, 'A requester who isn''t a lead sees only their own request');
select is((select count(*)::int from os.expense_history), 2, 'and its history');
select is((select count(*)::int from os.attachments where entity_type = 'expense'), 1, 'and its receipts');
select is((select count(*)::int from os.event_budgets), 0, 'but not the budget');
select throws_ok($$select * from api.event_finance(current_setting('t.e')::uuid)$$, 'P0403', null, 'or the event''s numbers');

select tests.login(:'vpev');
select is((select count(*)::int from os.expense_requests where requester_id <> :'vpev'::uuid), 0, 'An event lead who isn''t VP Finance sees only the requests they made');
select is((select count(*)::int from os.expense_requests where id = current_setting('t.r2')::uuid), 0, 'not another person''s');
select is((select count(*)::int from os.expense_history h where not exists (select 1 from os.expense_requests r where r.id = h.request_id and r.requester_id = :'vpev'::uuid)), 0, 'or its history');
select is((select count(*)::int from os.attachments a where a.entity_type = 'expense' and not exists (select 1 from os.expense_requests r where r.id = a.entity_id and r.requester_id = :'vpev'::uuid)), 0, 'or its receipts');
select is((select count(*)::int from os.expense_requests where id = current_setting('t.r1')::uuid), 1, 'and still sees their own request');
select is((select count(*)::int from os.event_budgets), 0, 'and not the budget');
select throws_ok($$select * from api.event_finance(current_setting('t.e')::uuid)$$, 'P0403', null, 'or the event''s numbers');
select is((select count(*)::int from api.attachment_path('f0000000-0000-0000-0000-0000000000f1')), 0, 'and can''t open someone else''s receipt');

select tests.login(:'cdou');
select is((select count(*)::int from os.expense_requests), 1, 'The person with the task sees only theirs');

select tests.login(:'vpfi');
select is((select count(*)::int from os.expense_requests), 8, 'The VP Finance sees them all');
select is((select count(*)::int from os.expense_history where request_id = current_setting('t.r5')::uuid), 6, 'and each one''s history');
select is((select array_agg(amount order by amount) from os.expense_history where request_id = current_setting('t.r5')::uuid and action = 'reimbursement_submitted'), array[31.00, 32.00]::numeric[], 'Every submission in the timeline carries its amount');
select is((select count(*)::int from os.attachments where entity_type = 'expense'), 2, 'and every receipt');
select is((select count(*)::int from api.attachment_path('f0000000-0000-0000-0000-0000000000f1')), 1, 'and opens them');

select tests.login(:'vpou');
select is((select count(*)::int from os.expense_requests), 0, 'An executive off the event sees no requests');
select is((select count(*)::int from os.expense_history), 0, 'no history');
select is((select count(*)::int from os.event_budgets), 0, 'no budgets');
select is((select count(*)::int from os.attachments where entity_type = 'expense'), 0, 'no receipts');
select is((select count(*)::int from api.attachment_path('f0000000-0000-0000-0000-0000000000f1')), 0, 'and can''t open one');
select throws_ok($$select * from api.event_finance(current_setting('t.e')::uuid)$$, 'P0403', null, 'The numbers are refused');
select throws_ok($$select * from api.finance_overview()$$, 'P0403', null, 'and so is the overview');

select tests.login(:'pres');
select is((select count(*)::int from os.expense_requests), 0, 'The President, with no part in the event, sees no requests');
select is((select count(*)::int from os.event_budgets), 0, 'no budgets');
select is((select count(*)::int from os.expense_history) + (select count(*)::int from os.attachments where entity_type = 'expense'), 0, 'no history or receipts');
select throws_ok($$select * from api.event_finance(current_setting('t.e')::uuid)$$, 'P0403', null, 'and no numbers');

select tests.login(:'adm');
select is((select count(*)::int from os.expense_requests), 0, 'A system administrator sees no requests');
select is((select count(*)::int from os.event_budgets), 0, 'no budgets');
select is((select count(*)::int from os.expense_history) + (select count(*)::int from os.attachments where entity_type = 'expense'), 0, 'no history or receipts');
select throws_ok($$select * from api.finance_overview()$$, 'P0403', null, 'and no overview');

select tests.login(:'frm');
select is((select count(*)::int from os.expense_requests), 0, 'A deactivated account sees no requests, even as a former lead and requester');
select is((select count(*)::int from os.event_budgets), 0, 'no budgets');
select is((select count(*)::int from os.expense_history), 0, 'no history');
select throws_ok($$select * from api.my_expense_events()$$, 'P0401', null, 'and nothing to request on');

-- ─── Open question for the owner: the VP Finance on an event ────────────────
-- The code lets whoever holds finance.manage ask for money on an event they lead and then
-- approve it themselves, because there is no second approver seat. These record that.
reset role;
insert into os.events (id, name, tier, starts_at, status, academic_year_id) values
  ('e0000000-0000-0000-0000-0000000000f2', 'Finance-led night', 'C', now() + interval '30 days', 'approved', private.current_year());
insert into os.event_leads (event_id, executive_id) values ('e0000000-0000-0000-0000-0000000000f2', :'vpfi');
select tests.login(:'vpfi');
select lives_ok($$select set_config('t.self', api.save_expense_request(null, 'e0000000-0000-0000-0000-0000000000f2', 'Own request', '', 15.00)::text, true)$$, 'VP Finance can request on an event they lead (open question for the owner)');
select lives_ok($$select api.decide_expense_request(current_setting('t.self')::uuid, 'approved', 15.00, 'Self approved', tests.ver('t.self'))$$, 'VP Finance can approve their own request (open question for the owner)');
select is((select status from os.expense_requests where id = current_setting('t.self')::uuid), 'approved', 'and the history shows the same person asking and deciding');

-- ─── Nobody moves the finance permission from the app ────────────────────────
select tests.login(:'adm');
select is((select count(*)::int from os.permission_grants where permission_key = 'finance.manage'), 1, 'One grant of the finance permission exists, for the VP Finance seat');
select throws_ok($$select api.set_permission_grant('finance.manage', null, null, null, 'a0000000-0000-0000-0000-000000000004', true)$$, 'P0403', 'The finance permission is set by a database migration, not from this screen', 'A system administrator can''t grant it to a person');
select throws_ok($$select api.set_permission_grant('finance.manage', null, (select id from os.positions where title = 'VP Events'), null, null, true)$$, 'P0403', 'The finance permission is set by a database migration, not from this screen', 'or to another position');
select throws_ok($$select api.set_permission_grant('finance.manage', 'director', null, null, null, true)$$, 'P0403', 'The finance permission is set by a database migration, not from this screen', 'or to a role');
select throws_ok($$select api.set_permission_grant('finance.manage', null, null, tests.dept('content'), null, true)$$, 'P0403', 'The finance permission is set by a database migration, not from this screen', 'or to a department');
select throws_ok($$select api.set_permission_grant('finance.manage', null, (select position_id from os.permission_grants where permission_key = 'finance.manage'), null, null, false)$$, 'P0403', 'The finance permission is set by a database migration, not from this screen', 'and can''t take it from the VP Finance');
select is((select count(*)::int from os.permission_grants where permission_key = 'finance.manage' and position_id = (select id from os.positions where title = 'VP Finance')), 1, 'which leaves the VP Finance''s grant in place');
select lives_ok($$select api.set_permission_grant('overview.view', null, null, null, 'a0000000-0000-0000-0000-000000000004', true)$$, 'Other permissions are granted as before');
select is((select count(*)::int from os.permission_grants where permission_key = 'overview.view' and executive_id = :'dirco'::uuid), 1, 'and the grant exists');
select lives_ok($$select api.set_permission_grant('overview.view', null, null, null, 'a0000000-0000-0000-0000-000000000004', false)$$, 'and taken away as before');
select is((select count(*)::int from os.permission_grants where permission_key = 'overview.view' and executive_id = :'dirco'::uuid), 0, 'and it is gone');

-- ─── Paying back never exceeds what was approved ────────────────────────────
reset role;
insert into os.events (id, name, tier, starts_at, status, academic_year_id) values
  ('e0000000-0000-0000-0000-0000000000f3', 'Cap night', 'C', now() + interval '40 days', 'approved', private.current_year());
insert into os.event_leads (event_id, executive_id) values ('e0000000-0000-0000-0000-0000000000f3', :'vpev');
select tests.login(:'vpev');
select set_config('c.over', api.save_expense_request(null, 'e0000000-0000-0000-0000-0000000000f3', 'Over approved', '', 60.00)::text, true);
select set_config('c.under', api.save_expense_request(null, 'e0000000-0000-0000-0000-0000000000f3', 'Under approved', '', 80.00)::text, true);
select set_config('c.sent', api.save_expense_request(null, 'e0000000-0000-0000-0000-0000000000f3', 'Over, not yet decided', '', 100.00)::text, true);
select set_config('c.bought', api.save_expense_request(null, 'e0000000-0000-0000-0000-0000000000f3', 'Not bought yet', '', 40.00)::text, true);
select tests.login(:'vpfi');
select api.decide_expense_request(current_setting('c.over')::uuid, 'approved', 50.00, '', tests.ver('c.over'));
select api.decide_expense_request(current_setting('c.under')::uuid, 'approved', 80.00, '', tests.ver('c.under'));
select api.decide_expense_request(current_setting('c.sent')::uuid, 'approved', 100.00, '', tests.ver('c.sent'));
select api.decide_expense_request(current_setting('c.bought')::uuid, 'approved', 40.00, '', tests.ver('c.bought'));
select api.set_event_budget('e0000000-0000-0000-0000-0000000000f3', 500.00, '');
select tests.login(:'vpev');
select api.submit_reimbursement(current_setting('c.over')::uuid, 65.00, (now() at time zone 'America/Toronto')::date, 'Paid cash');
select api.submit_reimbursement(current_setting('c.under')::uuid, 60.00, (now() at time zone 'America/Toronto')::date, 'Paid cash');
select api.submit_reimbursement(current_setting('c.sent')::uuid, 130.00, (now() at time zone 'America/Toronto')::date, 'Paid cash');

select tests.login(:'vpfi');
select is((select actual_amount::text || ' ' || payback_amount::text from os.expense_requests where id = current_setting('c.over')::uuid), '65.00 50.00', 'Paid over the approved amount, the person''s payment is kept and the pay-back is the approved amount');
select is((select actual_amount::text || ' ' || payback_amount::text from os.expense_requests where id = current_setting('c.under')::uuid), '60.00 60.00', 'Paid under it, they get back what they paid');
select is((select payback_amount from os.expense_requests where id = current_setting('c.bought')::uuid), null, 'Before anything is paid there is no pay-back');
select is((select row(pending, approved, spent, paid_back, remaining)::text from api.event_finance('e0000000-0000-0000-0000-0000000000f3')),
  '(0,270.00,210.00,0,250.00)', 'Sent in, spent and committed count the approved amount for an over-approved purchase and the amount paid for an under-approved one');
select lives_ok($$select api.decide_reimbursement(current_setting('c.over')::uuid, 'approved', '', tests.ver('c.over'))$$, 'The VP Finance approves the over-approved reimbursement');
select lives_ok($$select api.decide_reimbursement(current_setting('c.under')::uuid, 'approved', '', tests.ver('c.under'))$$, 'and the under-approved one');
select is((select amount from os.expense_history where request_id = current_setting('c.over')::uuid and action = 'reimbursement_approved'), 50.00, 'The approval in the timeline carries what will be paid back');
select is((select amount from os.expense_history where request_id = current_setting('c.over')::uuid and action = 'reimbursement_submitted'), 65.00, 'while the submission still shows what was paid');
select lives_ok($$select api.mark_reimbursed(current_setting('c.over')::uuid, '', tests.ver('c.over'))$$, 'Marking the over-approved one paid back');
select is((select amount from os.expense_history where request_id = current_setting('c.over')::uuid and action = 'reimbursed'), 50.00, 'records the approved amount as what was paid back');
select is((select row(approved, spent, paid_back, remaining)::text from api.event_finance('e0000000-0000-0000-0000-0000000000f3')),
  '(270.00,210.00,50.00,250.00)', 'Paid back counts the approved amount for the over-approved purchase');
select lives_ok($$select api.mark_reimbursed(current_setting('c.under')::uuid, '', tests.ver('c.under'))$$, 'The under-approved one is marked paid back too');
select is((select row(budget, pending, approved, spent, paid_back, remaining)::text from api.finance_overview() where event_id = 'e0000000-0000-0000-0000-0000000000f3'),
  '(500.00,0,270.00,210.00,110.00,250.00)', 'and the overview agrees: paid back is 50 plus 60, and the extra 15 paid out of pocket is nowhere in the club''s totals');

-- ─── What was recorded ──────────────────────────────────────────────────────
reset role;
-- 11: the ten steps, plus expense.own_request from 20261208000300 (the VP Finance deciding their own request above).
select is((select count(distinct action)::int from os.audit_log where entity_type = 'expense' and action like 'expense.%'), 11, 'Each kind of step is in the audit log');
select is((select count(*)::int from os.audit_log where action = 'budget.set' and entity_id = current_setting('t.e')::uuid), 2, 'and each budget change');
select is((select coalesce(array_agg(distinct k order by k), '{}') from os.audit_log, jsonb_object_keys(changes) k where entity_type = 'expense' or action = 'budget.set'),
  array['attachment_id', 'fields', 'from', 'receipt', 'status', 'to'], 'The audit log keeps only statuses, field names and ids, under a fixed set of keys');
select is((select count(*)::int from os.audit_log a, jsonb_path_query(a.changes, 'strict $.**') v
  where (a.entity_type = 'expense' or a.action = 'budget.set') and jsonb_typeof(v) in ('number', 'string')
    and (jsonb_typeof(v) = 'number' or (v #>> '{}') ~ '^-?[0-9]+([.,][0-9]+)?$'
      or (v #>> '{}') in ('Posters', 'Print 40 posters', 'Banner', 'Stage banner', 'Stage banner, bigger', 'Markers', 'Tape', 'Table cloths', 'Lanyards', 'Name tags', 'Own request',
        'Within the poster budget', 'Use what we have', 'Less than asked', 'Need the till slip', 'Wrong date', 'Not something we reimburse', 'Receipt matches', 'e-transfer sent', 'Self approved',
        'Paid cash at the market', 'Till slip lost, paid cash', 'Supplier sent none', 'Venue is covered by the faculty'))), 0, 'and no value in it is an amount, an item, a reason or a note');
-- Since 20261208000300 every step tells the next person (tested in 11_finance_notices.sql). Email still goes only
-- through the daily digest, never a job per expense.
select is((select count(*)::int from os.jobs where entity_type = 'expense'), 0, 'No email job is queued per expense');

select * from finish();
rollback;
