import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DangerZone } from "@/components/os/ApplicationsBoard";
import { BookingLink, Dropped, SendOrder, TrackerTable, Waitlist } from "@/components/os/RepTracker";
import { Page, Stat } from "@/components/os/ui";
import { osSiteUrl } from "@/lib/os/config";
import { requireMe } from "@/lib/os/dal";
import { RpcError, rpc } from "@/lib/os/supabase";
import { REP_INTERVIEW_PATH } from "@/lib/applyRoutes";
import type { RepTracker } from "@/lib/repReview";

export const metadata: Metadata = { title: "Interviews" };

// The First Year Rep interviews, to his sketch of 30 Nov 2026: the shortlist with who
// interviews each person, their booked time, status and decision. No scores here;
// each applicant's own page has them. Scoring lives on /os/applications/all.
export default async function InterviewsPage() {
  await requireMe();
  // The database decides who may see this. Anyone off the reviewer list gets a
  // 404, the same as a page that does not exist.
  let tracker: RepTracker;
  try {
    tracker = await rpc<RepTracker>("rep_tracker");
  } catch (error) {
    if (error instanceof RpcError && error.code === "P0404") notFound();
    throw error;
  }
  const n = tracker.rows.length;
  const count = (f: (r: RepTracker["rows"][number]) => boolean) => tracker.rows.filter(f).length;
  const picks = count(r => ["pick", "offer_sent", "accepted"].includes(r.decision));
  return (
    <Page eyebrow="First Year Rep hiring" title="Interviews"
          subtitle="Visible to the hiring reviewers only. Applicants book their own time; WEC OS fills in who and when. You pick the status and decision."
          actions={<Link className="os-btn os-btn-ghost" href="/os/applications/all">All applicants and scoring</Link>}>
      <div className="os-stack-lg">
        <div className="os-stats">
          <Stat label="Booked" value={`${count(r => r.interview_at !== null)} of ${n}`} />
          <Stat label="Links to send" value={`${count(r => r.status === "booked")}`} />
          <Stat label="Interviewed" value={`${count(r => r.status === "interviewed")} of ${n}`} />
          <Stat label="Picked" value={`${picks} of ${n}`} />
        </div>
        <BookingLink tracker={tracker} url={`${osSiteUrl()}${REP_INTERVIEW_PATH}`} />
        <SendOrder tracker={tracker} />
        <TrackerTable tracker={tracker} />
        <Waitlist tracker={tracker} />
        <Dropped tracker={tracker} />
        {/* VP Operations only (the database refuses anyone else too). */}
        {tracker.can_close_round ? <DangerZone count={tracker.application_count} /> : null}
      </div>
    </Page>
  );
}
