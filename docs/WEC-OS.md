# WEC OS

The private workspace for the WEC executive team, under `/os`. For whoever runs it, now and in future years. The public site does not depend on any of this.

## How it fits together

| Part | Where | Notes |
| --- | --- | --- |
| Screens | `src/app/os/`, `src/components/os/` | Server-rendered. No Supabase client in the browser. |
| Session refresh | `src/proxy.ts` | Runs on `/os` only, so the public site stays static. |
| Calls to the database | `src/lib/os/` | With the signed-in person's own token, so access rules always apply. |
| Everything else | `supabase/migrations/` | Tables, access rules, workflows, automation. |

Three database schemas. `os` holds tables, readable under row level security and not writable by any client. `api` holds functions, the only way to change anything, each checking its own caller. `private` holds helpers and is never exposed.

The service key bypasses the access rules. It is used only in `src/lib/os/admin.ts`, for Auth admin calls and signing file URLs after an `api` function has authorized the person, and by the job routes.

## Run it locally

Needs Docker.

```sh
npx supabase start
npm run build
npm run test:db     # database rules and workflows
npm run test:os     # the app in a browser; resets the local database first
```

To click around, put the values `npx supabase status` prints into `.env.local` as `SUPABASE_URL` and `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`, set `WEC_OS_SITE_URL=http://localhost:3000`, and run `npm run dev`. Sign in at `/os/login` as anyone in `supabase/seed.local.sql`; the password is `local-test-password`. Local email lands at http://127.0.0.1:54324. Invitation links are built from `site_url` in `supabase/config.toml`, which points at port 3002 for the tests.

After any migration that adds a function, keep `20261031000900_os_finalize.sql`'s revoke as the last step of your migration. `supabase/tests/00_lockdown.sql` fails otherwise. Regenerate types with `npx supabase gen types typescript --local --schema os --schema api > src/lib/os/database.types.ts`.

## Going live

Do these in order. Nothing here touches the public site until the Vercel step, and that step only adds variables.

1. **Create a Supabase project** on the free plan. The club's project is in `us-west-2`, and the privacy policy says the data is in the United States, so a move has to change both.
2. **Auth settings.**
   - Authentication → Sign In / Providers → Email: keep the provider **on**, turn **"Allow new users to sign up" off**. Turning the email provider itself off also stops password logins.
   - URL Configuration: Site URL `https://www.joinwec.ca/os`.
   - Passwords: minimum length 10.
3. **Email.** Verify a sending subdomain in Resend (for example `mail.joinwec.ca`), which needs a few DNS records. Under Authentication → SMTP, enter Resend's SMTP details. The built-in sender only reaches your Supabase team, at two emails an hour, so invitations do not work without this.
4. **Email templates.** Copy `supabase/templates/invite.html` and `recovery.html` into Authentication → Email Templates. These send people to a page with a button, so a mail scanner opening the link cannot use it up. The default templates will not work.
5. **API settings.** Project Settings → Data API → Exposed schemas: `os, api`. Remove `public`.
6. **Run the migrations:** `npx supabase link --project-ref <ref>`, then `npx supabase db push`. Do not run `seed.local.sql` there.
7. **Check the automation.** In the SQL editor: `select jobname, schedule from cron.job;` should show `wec-os-sweep`. If it does not, the project has no pg_cron: schedule a call to `POST /api/os/jobs/sweep` in the GitHub Action instead.
8. **Vercel variables,** Production only, so previews cannot reach real data: everything under "WEC OS" in `.env.example`. Redeploy.
9. **Let the database wake the email worker.** In the SQL editor, with your values:
   ```sql
   insert into private.config (key, value) values
     ('jobs_url', 'https://www.joinwec.ca/api/os/jobs/email'),
     ('jobs_secret', '<the same value as WEC_OS_JOBS_SECRET>');
   ```
10. **Health check.** In the GitHub repository: variable `WEC_OS_URL` (`https://www.joinwec.ca`) and secret `WEC_OS_JOBS_SECRET`. Run "WEC OS health" once by hand.
11. **Create the first administrator:** `node scripts/os-bootstrap-admin.mjs` (usage at the top of the file). It refuses to run a second time.

12. **Function region.** Consider setting Vercel's function region to Oregon (`pdx1`) to sit beside the database. It also moves the two public form routes, so it is a separate decision.

**Creating everyone at once:** `node scripts/os-create-accounts.mjs <list.csv> --dry-run`, then again without `--dry-run` (the list's format is at the top of the file). This works instead of step 11 too: mark at least one person `admin`. The list and the passwords it writes stay outside this repository, which is public. Each person gets their temporary password from you, one at a time. Their account stays closed until they replace it, and anyone who loses theirs can use Forgot your password.

Or invite people one at a time from `/os/admin/executives`. Have at least two administrators. With two or more, nobody can change their own access or reshape a seat, role or department they sit in, so each checks the other. A sole administrator is exempt from those limits because nobody else could act, which also means that person could give themselves any access, with only the audit log to show it.

## Backups

The free plan has no downloadable backups. Decide on one of these before relying on the system:

- **Free:** a nightly `pg_dump`, encrypted, committed to a **separate private repository**. Never here: this repository is public, and so are its Actions artifacts. It covers the database, not attached files.
- **Paid:** Supabase Pro, $25 a month, adds daily backups kept for seven days and removes pausing.

```yaml
# In a private repository. Secrets: SUPABASE_DB_URL, BACKUP_PASSPHRASE.
name: WEC OS backup
on: { schedule: [{ cron: "0 7 * * *" }], workflow_dispatch: {} }
permissions: { contents: write }
jobs:
  backup:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: |
          sudo apt-get update -qq && sudo apt-get install -y -qq postgresql-client-17 || sudo apt-get install -y -qq postgresql-client
          pg_dump "$SUPABASE_DB_URL" --schema=os --schema=auth --no-owner | gpg --batch --symmetric --passphrase "$BACKUP_PASSPHRASE" -o "backup-$(date +%F).sql.gpg"
          git config user.name backup && git config user.email backup@users.noreply.github.com
          git add . && git commit -m "Backup $(date +%F)" && git push
        env:
          SUPABASE_DB_URL: ${{ secrets.SUPABASE_DB_URL }}
          BACKUP_PASSPHRASE: ${{ secrets.BACKUP_PASSPHRASE }}
```

Test a restore once, into a local stack, before trusting it.

## How the screens are organized

The top bar has **My tasks**, **Projects**, **Events**, **Teams**, **Calendar** and **Expenses**, plus **Team overview** for the Director of Administration and the President, **All of WEC** for the President and **Admin** for administrators. SOPs and meeting notes open from each team's page and from the menu under your initials.

A new executive lands on a welcome guide once, then on My tasks. Every task belongs to a project. A task is for a person, or for another team, whose VP takes it, assigns it or declines it. The team doing it marks it done, with no sign-off, and the team that asked can reopen it. A project is either just one team's, or shared with the teams its creator chooses, with no approval step.

## Who can see what

Every rule below lives in the database, and `supabase/tests/01_access_matrix.sql` proves it.

- **President:** every project and task. Approves events. No technical admin rights from the position.
- **System Administrator:** accounts, structure, permissions, templates, automation, audit. Sees the schedule (names, dates, status), not task content. A person can be both.
- **Vice President:** their department in full, and answers its cross-team requests.
- **Director / Coordinator:** their department's shared work, except restricted tasks. A request reaches them only after their VP accepts it. VPs, Directors and Coordinators hold the same permissions, listed under Admin, Permissions. A VP differs by holding the lead seat, which is what receives requests, sees restricted tasks and manages all of the team's projects, and by the SOP rule below.
- **SOPs:** a team's VP or the President creates and edits them, and only the President approves them, every version. The President can publish their own drafts directly. The rest of the team can read drafts. With the President's seat open nothing gets published.
- **Internal projects:** the owning team and the President. Linking to an event opens nothing. A team can choose to show an event lead a name and a percentage, never tasks.
- **Shared projects (kind `GLOBAL`):** every executive sees the name and progress. Tasks stay with the teams chosen.
- **Cross-team tasks:** both teams see that one task and the name of the project it belongs to, and nothing else from it.
- **Expenses (finance):** a person sees the expense requests they made, and nobody else's. An event lead is no exception: they see only their own requests. The VP Finance, who holds `finance.manage`, is the only one who sees every request, every event's budget and its totals, and who decides every step and sets budgets. The same rules cover a request's history and its receipts. Everyone else, including administrators, sees none of it, and the audit log holds statuses and field names but never an amount, an item or a note. `supabase/tests/10_finance.sql` proves it.
- **Vacant seats:** a request goes to the next filled seat up the reporting line. With the President's seat vacant too, it waits on the admin overview, showing only which department it is for.

Change defaults under Administration → Permissions, except `finance.manage`, which the screen shows but cannot change. Internal privacy, archives being read-only and the audit log being uneditable are not settings.

## Templates and automation

Approving an event generates its projects and tasks inside that one transaction, so a bad template fails the approval and leaves nothing half made. Edit templates under Administration → Templates: each save is a new version, is checked on save, and projects keep the version that made them.

Everything else runs in a sweep every 15 minutes. It is safe to run twice: unique keys stop duplicates, whichever process gets there first. Look under Administration → Jobs for failures, each with a Retry, and Automation for the log of every run. The overview warns if the sweep has stopped.

Dates set by hand are never moved by a reschedule. A template date that has already passed becomes the day of generation, and the task says so.

There are two kinds of email. The daily digest says how many notifications are waiting. When a team is added to a project, whether chosen for a shared project, added later or given a project by an approved event, everyone on that team gets an email naming the team and the project, sent within about 15 minutes. Neither carries task titles, details or comments. Turning off email in a profile stops both.

## The weekly summary

Every Monday the sweep gives the Director of Administration a task, due Sunday at 11:59 pm. It opens a form with three sections and a place for photos. Review draft lays it out, with buttons to copy the addresses, subject and email and to download the photos. They send it from their own email, because the site's email is often sent to Junk at Western and carries no content, then press Mark as sent. A sent summary can't be changed.

## The team overview

Team overview lists each team's active projects, tasks, assignees, dates, status, completion and deliverables. The `overview.view` permission gives access, and it is granted to the President and to the Director of Administration's position. Everything it lists opens, to read only: `private.can_view_project` and `private.can_view_task` add the overview to the read rules, while every function that changes something still checks `can_read_project` and `can_read_task`, so an overview reader can't comment, tick, upload or hand in. Restricted tasks stay hidden from everyone but the President. The system's own projects (handovers, weekly summaries) stay out.

## Deliverables

Some event tasks hand something to the other teams: the venue, the run-of-show, the budget, sponsor commitments, guest bios and so on. A template task names it with `deliverable` (`kind` is `document`, `link` or `text`), and the task gets a row in `os.task_deliverables` when it is made. Whoever can edit the task hands it in from the task page, with `api.hand_in_deliverable`. A required deliverable has to be handed in before the task can be done; a trigger on `os.tasks` enforces that whichever function marks it done. Everyone on a team working on the same event, and the event's leads, can see what was handed in, on the event page (`api.event_deliverables`), including a handed-in file, without being able to open the task itself.

When a deliverable is handed in or replaced, the teams it is for hear about it. The template's `deliverable.notify` lists their slugs, `president` adds the President, and an empty list means every team on the event. Everyone on those teams gets a notification that opens the event page, and an email whose subject reads like "Outreach handed in the guest bios and headshots for Pitch Competition" (or "updated" for a replacement). The email names the team, the deliverable (`deliverable.name`) and the event, and links to the event page. What was handed in is never in the email. The sweep wakes the email route, so emails go out within about 15 minutes. People can turn these off under Profile → Notifications.

## Finance

People working on an event ask for money before they buy, and are paid back after. Nothing here sends an email or a notification. The club card, vendor invoices, paying people directly, income, taxes and categories are not part of it. Amounts are in Canadian dollars.

Who may ask: an executive who is a lead of the event, or leads or takes part in one of its event projects, or holds a task in one. The event has to be approved or in progress (`private.can_request_expense`, `api.my_expense_events`). Each request is one row in `os.expense_requests`, and its `status` is the only record of where it stands.

| Status | Shown as | What happens next |
| --- | --- | --- |
| `requested` | Waiting for approval | The requester can change or withdraw it. The VP Finance approves, with an amount, or rejects, with a note. |
| `approved` | Approved | The requester buys it, then sends a reimbursement with what they paid, the purchase date and a receipt. Or they withdraw. |
| `reimbursement_submitted` | Reimbursement sent | The VP Finance approves, sends it back with a note, or rejects with a note. The review shows what was approved, what was paid and what will be paid back, and warns if the purchase is over the approved amount or dated before the approval. |
| `reimbursement_returned` | Sent back | The requester fixes it and sends it again. It can't be withdrawn from here. |
| `reimbursement_approved` | Reimbursement approved | The VP Finance marks it paid back, for the amount to pay back (below). |
| `reimbursed`, `rejected`, `reimbursement_rejected`, `withdrawn` | Paid back, Rejected, Reimbursement rejected, Withdrawn | Closed. |

A reimbursement needs a receipt or a reason there isn't one, and a purchase date no later than today in Toronto. Receipts are uploaded and removed on the request page, only by the requester, and only while it is approved or sent back. They are kept in the private attachments bucket and open through `/os/attachments/[id]`. Every decision and every step is written to `os.expense_history`, which is what the request page shows under What happened.

The `finance.manage` permission belongs to the VP Finance seat and cannot be granted or removed on the Permissions screen. The database refuses it, and the screen shows it without controls. Only a migration changes who holds it.

Who sees finance: a requester sees their own requests, with their history and receipts, and nobody else's. The VP Finance (`finance.manage`) sees every request, each event's budget and its totals (`api.event_finance`). Nobody else sees any of that, event leads included, so a lead who is not the VP Finance sees only the requests they made themselves (`private.can_read_expense`). On the event page, someone who may ask for money sees Request an expense and their own requests, with no budget or numbers, and someone who may neither ask nor manage sees no finance section.

Each event can have a budget (`os.event_budgets`), set by the VP Finance from the event page, separate from the estimated budget on the event form. **What is paid back.** The club never pays more than was approved. The amount paid back is the smaller of the amount the person paid and the approved amount, kept in one place: the stored column `os.expense_requests.payback_amount`. What the person paid stays in `actual_amount` and is shown everywhere. If they paid more than was approved, the extra is theirs and is not club spending. If they paid less, they get back what they paid. The reviewer sees the overage warning and "Will be paid back" before approving. The requester sees "You paid X and Y was approved, so Y is what you get back", live while typing the amount and again after sending. The To pay back list, the Pay it back step and the timeline entries for approval and payment show the amount to pay back.

For an event the numbers are Budget, Waiting for approval, Approved, Spent, Paid back and Left, all from `private.event_finance_numbers`. Approved is the approved amounts of every request past approval, and includes what was later spent. Spent is the amount to pay back for every purchase sent in, including those sent back, approved or paid back. Paid back is the amount to pay back for requests marked paid back. Left is the budget minus committed money: the approved amount until a purchase is sent in, the amount to pay back after. Left ignores requests still waiting, and a purchase paid over its approval takes only the approved amount from it.

**Budget warning.** On a request waiting for approval, the VP Finance (only `finance.manage` sees it, from `api.event_finance`) sees a warning, and approval still goes through. If the event has no budget: "This event has no budget set." If the amount asked for is more than Left: "Approving $X takes this event $Y over its budget of $Z." It uses the amount asked for, since the approved amount can be edited. Exactly on budget gives no warning.

The screens are the request form (`/os/finance/new`), a request (`/os/finance/[id]`) and the Budget and expenses section of the event page, which shows only what the viewer may see. Expenses (`/os/finance`) is each person's own requests, and for the VP Finance it has three tabs, none of them visible to anyone else:

- **Overview** (`/os/finance`). Outstanding: tiles for requests waiting for approval, approved but not paid back yet (what is still owed), and receipts missing, each linking to the matching list. Then Waiting on you, the three queues oldest first. Then How finance is doing for the current school year: the totals, the events that are over budget, and a spending bar for every event.
- **Requests** (`/os/finance/requests`). Every request, filtered by event and status and sorted by date, amount or event, with a count and a total. Picking one event also shows that event's numbers. The filters are a plain form and the choices are in the address, so a view can be shared.
- **Budgets** (`/os/finance/budget`, lists the events the viewer can read, so a new event appears once it is approved). The numbers for each event in a school year, sorted by date, name, most spent or least left, with a link to that event's expenses.

All three work from the same request rows and `api.finance_overview`, so there is nothing extra to keep in step in the database.

## The year-end transition

Administration → Academic years, a few weeks before the new team takes over.

1. **Start the transition.** Saves the current roster. Nothing else changes.
2. **Generate handover projects.** One private project per department.
3. **Record departures.** For each person leaving, choose who takes their open work. Their account closes immediately; their name stays on what they did.
4. **Finish.** Makes the new year current and ends every position from the old one. Accounts stay open, so returning executives keep their logins.
5. **Assign the new roster, right away,** and invite new people. Until then, nobody holds a position, so nobody but administrators can do much. A sole administrator may assign their own position; with two or more, the other one has to.

New executives inherit their department's history automatically, because access follows the position and not the person.

## If something goes wrong

- **Someone lost access or left suddenly:** Administration → Executives → Deactivate. Immediate, even for a session already open.
- **Something was archived by mistake:** Administration → Archives. Needs a reason, which goes in the audit log.
- **Emails stopped:** Administration → Jobs. Resend's free plan stops at 100 emails a day.
- **The sweep stopped:** the health action fails and the overview says so. On the free plan, check whether the project was paused for inactivity, and restore it from the Supabase dashboard.
