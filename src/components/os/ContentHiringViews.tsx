import Link from "next/link";
import { ContentDangerZone, ContentList, ContentReviewForm, Rating, ResumeViewer, StatusPill } from "@/components/os/ContentHiring";
import { Page, Panel, Stat } from "@/components/os/ui";
import type { ActionResult } from "@/lib/os/types";
import { CONTENT_STAGES, type ContentFieldId } from "@/lib/contentApplications";
import {
  CONTENT_HIRING_PATH, torontoDateTime,
  type ContentApplicationFull, type ContentList as ContentListData, type ContentReview,
} from "@/lib/contentReview";

/**
 * The two Content hiring pages, as plain views over the data the database sent.
 * The pages in src/app/os/(app)/content-hiring fetch; these only draw.
 */

export function ContentHiringView({ list, base = CONTENT_HIRING_PATH, demo }: {
  list: ContentListData; base?: string;
  // Only the local demo passes these; WEC OS uses the real actions.
  demo?: { setOpen: (state: ActionResult, fd: FormData) => Promise<ActionResult>; closeRound: (state: ActionResult, fd: FormData) => Promise<ActionResult> };
}) {
  const n = list.rows.length;
  const count = (f: (r: ContentListData["rows"][number]) => boolean) => list.rows.filter(f).length;
  return (
    <Page eyebrow="Content team hiring" title="Applicants"
          subtitle="Visible to the VP Content only. Read each application and resume, rate it, and track it through to an offer. Book interviews in your own Calendly and put the time on the applicant's page.">
      <div className="os-stack-lg">
        <div className="os-stats">
          <Stat label="Applications" value={n} />
          <Stat label="Not looked at yet" value={count(r => r.status === "new")} />
          <Stat label="Interviews booked" value={count(r => r.status === "interview_booked")} />
          <Stat label="Form" value={list.open ? "Open" : "Closed"} />
        </div>
        <ContentList rows={list.rows} base={base} />
        <ContentDangerZone open={list.open} count={n} setOpenAction={demo?.setOpen} closeAction={demo?.closeRound} />
      </div>
    </Page>
  );
}

// Form field id → database column, where they differ.
const COLUMN: Partial<Record<ContentFieldId, keyof ContentApplicationFull>> = {
  westernEmail: "western_email", lowSignups: "low_signups", otherClubs: "other_clubs",
};

export function ContentApplicantView({ r, resumeSrc, base = CONTENT_HIRING_PATH, reviewAction }: {
  r: ContentReview; resumeSrc: string; base?: string;
  // Only the local demo passes this; WEC OS uses the real save.
  reviewAction?: (state: ActionResult, fd: FormData) => Promise<ActionResult>;
}) {
  const a = r.application;
  // Every question in the form's own words and order, except the ones in the title.
  const answers = CONTENT_STAGES.flatMap(s => s.qs)
    .filter(q => q.id !== "name" && q.id !== "westernEmail")
    .map(q => [q.label, String(a[COLUMN[q.id] ?? (q.id as keyof ContentApplicationFull)] ?? "")] as const);
  return (
    <Page eyebrow="Content team hiring" title={a.name} subtitle={`${a.program}, ${a.year} · applied ${torontoDateTime(a.submitted_at)}`}>
      <div className="os-stack-lg">
        <div className="os-row" style={{ flexWrap: "wrap" }}>
          <Link className="os-btn os-btn-ghost" href={base}>All applicants</Link>
          {r.prev_id ? <Link className="os-btn os-btn-ghost" href={`${base}/${r.prev_id}`}>Previous applicant</Link> : null}
          {r.next_id ? <Link className="os-btn os-btn-ghost" href={`${base}/${r.next_id}`}>Next applicant</Link> : null}
        </div>
        <div className="os-ch-contact">
          <StatusPill value={a.status} /> <Rating value={a.rating} />
          {a.interview_at ? <span>Interview {torontoDateTime(a.interview_at)}</span> : null}
          <a className="os-btn os-btn-ghost" href={`mailto:${a.western_email}`}>Email {a.western_email}</a>
        </div>
        <div className="os-split">
          <Panel title="Application">
            <dl className="os-stack os-ch-answers">
              {answers.map(([q, v]) => (
                <div key={q}><dt className="os-muted">{q}</dt><dd>{v || "Not answered"}</dd></div>
              ))}
            </dl>
          </Panel>
          {/* key: a fresh form per applicant, so values never carry over between pages */}
          <ContentReviewForm key={`${a.id}-${a.reviewed_at}`} a={a} action={reviewAction} />
        </div>
        <ResumeViewer src={resumeSrc} name={a.name} />
      </div>
    </Page>
  );
}
