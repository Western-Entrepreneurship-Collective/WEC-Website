import type { Metadata } from "next";
import Link from "next/link";
import { PRIVACY_PATH } from "@/lib/privacy";
import { Logo } from "@/components/graphics/DraftGraphics";
import { RepInterviewBooking } from "@/components/sections/RepInterviewBooking";
import "@/styles/exec-applications.css";

/**
 * First Year Rep interview booking, for the shortlisted applicants only. The link
 * goes out by email from the hiring reviewers; the page is not linked from the
 * site and not indexed. Open while WEC_REP_BOOKING=on (src/lib/repBookingServer.ts).
 *
 * ⛔ This folder's name IS the URL and must match REP_INTERVIEW_PATH in
 * src/lib/applyRoutes.ts.
 */
export const metadata: Metadata = {
  title: "Book your First Year Rep interview — WEC",
  description: "For First Year Rep applicants on the interview list.",
  robots: { index: false, follow: false },
};

export default function RepInterviewPage() {
  return (
    <main className="exec-page">
      <header className="exec-head">
        <Link href="/" className="exec-brand" aria-label="Western Entrepreneurship Collective — home">
          <Logo reversed priority />
        </Link>
        <span className="micro">WEC First Year Rep Interviews</span>
      </header>
      <RepInterviewBooking />
      <footer className="exec-foot">
        <Link href={PRIVACY_PATH} className="apply-privacy">Privacy policy</Link>
      </footer>
    </main>
  );
}
