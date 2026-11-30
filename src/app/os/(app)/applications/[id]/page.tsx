import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RepScoreForm, ShortlistButton } from "@/components/os/ApplicationsBoard";
import { DecisionPill, InterviewPanel, StatusBar } from "@/components/os/RepTracker";
import { Page, Panel } from "@/components/os/ui";
import { requireMe } from "@/lib/os/dal";
import { RpcError, rpc } from "@/lib/os/supabase";
import { REP_STAGES, type RepFieldId } from "@/lib/repApplications";
import { INTERVIEW_STATUSES, REVIEW_AREAS, SHORTLIST_SIZE, type RepApplicationFull, type RepReview, type RepTracked } from "@/lib/repReview";

export const metadata: Metadata = { title: "Application" };

type ScoreRow = { name: string; areas: number[]; total: number; note: string };

// Every score side by side: one row per reviewer, each area, the total, the note,
// and the average underneath. Shown once you have saved yours, or straight away
// for someone on the interview list (api.rep_tracked).
function ScoresTable({ rows }: { rows: ScoreRow[] }) {
  const avg = rows.reduce((s, x) => s + x.total, 0) / rows.length;
  return (
    <Panel title="Scores">
      <div className="os-table-wrap" tabIndex={0} role="group" aria-label="Scores">
        <table className="os-table">
          <thead>
            <tr><th scope="col">Reviewer</th>{REVIEW_AREAS.map(a => <th key={a} scope="col">{a}</th>)}<th scope="col">Total</th><th scope="col">Why</th></tr>
          </thead>
          <tbody>
            {rows.map(x => (
              <tr key={x.name}>
                <th scope="row">{x.name}</th>
                {x.areas.map((v, i) => <td key={i}>{v} / 5</td>)}
                <td><strong>{x.total} / 20</strong></td>
                <td>{x.note}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><th scope="row">Average</th>{REVIEW_AREAS.map((a, i) => <td key={a}>{(rows.reduce((s, x) => s + x.areas[i], 0) / rows.length).toFixed(1)}</td>)}<td><strong>{avg.toFixed(1)} / 20</strong></td><td className="os-muted">{rows.length} scored</td></tr>
          </tfoot>
        </table>
      </div>
    </Panel>
  );
}

// Form field id → database column, where they differ.
const COLUMN: Partial<Record<RepFieldId, keyof RepApplicationFull>> = {
  westernEmail: "western_email", event: "event_idea", showUp: "show_up", execNext: "exec_next",
};

export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  await requireMe();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  let r: RepReview;
  try {
    r = await rpc<RepReview>("rep_get", { p_id: id });
  } catch (error) {
    if (error instanceof RpcError && error.code === "P0404") notFound();
    throw error;
  }
  // Null unless this person is on the interview list (or was taken off it).
  const tracked = await rpc<RepTracked>("rep_tracked", { p_id: id });
  const a = r.application;
  const allScores: ScoreRow[] = tracked
    ? tracked.scores
    : r.mine && r.others.length ? [{ name: "You", ...r.mine }, ...r.others] : [];
  // Every question in the form's own words and order, except name and email (in the title).
  const answers = REP_STAGES.flatMap(s => s.qs)
    .filter(q => q.id !== "name" && q.id !== "westernEmail")
    .map(q => [q.label, a[COLUMN[q.id] ?? (q.id as keyof RepApplicationFull)]] as const);

  return (
    <Page eyebrow="First Year Rep hiring" title={a.name} subtitle={a.western_email}>
      <div className="os-stack-lg">
        <div className="os-row">
          <Link className="os-btn os-btn-ghost" href="/os/applications">Back to interviews</Link>
          <Link className="os-btn os-btn-ghost" href="/os/applications/all">All applicants</Link>
          {r.prev_id ? <Link className="os-btn os-btn-ghost" href={`/os/applications/${r.prev_id}`}>Previous applicant</Link> : null}
          {r.next_id ? <Link className="os-btn os-btn-ghost" href={`/os/applications/${r.next_id}`}>Next applicant</Link> : null}
        </div>
        <Panel title="Application">
          <div className="os-split">
            <dl className="os-stack">
              {answers.map(([q, v]) => (
                <div key={q}><dt className="os-muted">{q}</dt><dd style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}>{v || "Not answered"}</dd></div>
              ))}
            </dl>
            {tracked ? (
              <div className="os-stack">
                {tracked.shortlisted ? (
                  <InterviewPanel key={`${a.id}-${tracked.status}-${tracked.decision}-${tracked.meeting_url}-${tracked.note}-${tracked.interview_at}`} row={{ ...tracked, id: a.id, name: a.name, year: a.year, program: a.program, updated_at: null, updated_by: null }} />
                ) : (
                  <p><StatusBar value={tracked.status} /> {INTERVIEW_STATUSES[tracked.status]} <DecisionPill value={tracked.decision} /> <span className="os-muted">Taken off the interview list.</span></p>
                )}
                {/* Scores are open here, so a new score would not be blind: scoring stops. */}
                {r.mine ? <RepScoreForm key={`score-${a.id}`} id={a.id} mine={r.mine} locked /> : <p className="os-muted">Scoring is closed for people on the interview list.</p>}
              </div>
            ) : (
              <div className="os-stack">
                {/* key: a fresh form per applicant, so values never carry over between pages */}
                <RepScoreForm key={a.id} id={a.id} mine={r.mine} locked={r.locked} />
                <ShortlistButton id={a.id} shortlisted={r.shortlisted} full={r.shortlist_count >= SHORTLIST_SIZE} />
                <p className="os-muted">
                  {r.mine
                    ? r.others.length ? "Everyone's scores are in the table below." : "No one else has scored this yet."
                    : "Other reviewers' scores stay hidden until you save yours."}
                </p>
              </div>
            )}
          </div>
        </Panel>
        {allScores.length ? <ScoresTable rows={allScores} /> : null}
      </div>
    </Page>
  );
}
