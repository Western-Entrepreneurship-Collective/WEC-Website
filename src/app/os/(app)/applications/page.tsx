import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DangerZone } from "@/components/os/ApplicationsBoard";
import { Dropped, SendOrder, TrackerTable, Waitlist } from "@/components/os/RepTracker";
import { Page, Stat } from "@/components/os/ui";
import { requireMe } from "@/lib/os/dal";
import { RpcError, rpc } from "@/lib/os/supabase";
import type { RepTracker } from "@/lib/repReview";

export const metadata: Metadata = { title: "Interviews" };

// The First Year Rep interviews: the shortlist with every score, who interviews
// each person, when, how it went and the decision. Scoring lives on
// /os/applications/all, unchanged.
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
          subtitle="Visible to the hiring reviewers only. Each person books with whichever interviewer suits them; record it here so everyone sees the same list."
          actions={<Link className="os-btn os-btn-ghost" href="/os/applications/all">All applicants and scoring</Link>}>
      <div className="os-stack-lg">
        <div className="os-stats">
          <Stat label="Booked" value={`${count(r => r.status === "booked" || r.status === "interviewed")} of ${n}`} />
          <Stat label="Interviewed" value={`${count(r => r.status === "interviewed")} of ${n}`} />
          <Stat label="Picked" value={`${picks} of ${n}`} />
          <Stat label="Offers accepted" value={`${count(r => r.decision === "accepted")} of ${picks}`} />
        </div>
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
