import type { Metadata } from "next";
import Link from "next/link";
import { PRIVACY_PATH } from "@/lib/privacy";
import { Logo } from "@/components/graphics/DraftGraphics";
import { ContentApplicationForm } from "@/components/sections/ContentApplicationForm";
import { CONTENT_APPLICATIONS_PATH } from "@/lib/applyRoutes";
import "@/styles/exec-applications.css";

/**
 * WEC Content team applications 2026-27. Sami's order, 7 Dec 2026.
 *
 * ⛔ This folder's name IS the URL and must match CONTENT_APPLICATIONS_PATH in
 * src/lib/applyRoutes.ts. Same stylesheet as every WEC application form.
 */
export const metadata: Metadata = {
  title: "Content team applications 2026-27 — WEC",
  description: "Apply to join the WEC Content team, 2026-27. For Western students.",
  ...(process.env.NEXT_PUBLIC_SITE_URL ? { alternates: { canonical: CONTENT_APPLICATIONS_PATH } } : {}),
  openGraph: {
    title: "Content team applications 2026-27 — WEC",
    description: "Apply to join the WEC Content team, 2026-27. For Western students.",
    type: "website",
    locale: "en_CA",
  },
};

export default function ContentApplicationsPage() {
  return (
    <main className="exec-page">
      <header className="exec-head">
        <Link href="/" className="exec-brand" aria-label="Western Entrepreneurship Collective — home">
          <Logo reversed priority />
        </Link>
        <span className="micro">WEC Content Team Applications 2026-27</span>
      </header>
      <ContentApplicationForm />
      <footer className="exec-foot">
        <Link href={PRIVACY_PATH} className="apply-privacy">Privacy policy</Link>
      </footer>
    </main>
  );
}
