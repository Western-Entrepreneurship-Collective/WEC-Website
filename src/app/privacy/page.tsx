import type { Metadata } from "next";
import Link from "next/link";
import { Arrow, Logo } from "@/components/graphics/DraftGraphics";
import { PRIVACY_EMAIL, PRIVACY_PATH } from "@/lib/privacy";

/**
 * The privacy policy, word for word as the club approved it on 21 Sept 2026,
 * plus the executive accounts lines for WEC OS, confirmed 2 Nov 2026, and the
 * member list in Supabase (docs/MEMBERS.md), 3 Nov 2026.
 *
 * ⛔ Change the wording only with the club's say-so, and update LAST_UPDATED
 * whenever it changes: the policy itself promises that date moves.
 *
 * ⛔ Keep it true. Every line here is checked against what the site does:
 * the fields listed are the fields both forms send, "no cookies" and "no
 * analytics" hold because the public site loads neither (the session cookie
 * under /os is scoped to that path and is the one the policy names), and both forms refuse to
 * send anything until the visitor ticks the box that links here.
 */
const LAST_UPDATED = "3 November 2026";

export const metadata: Metadata = {
  title: "Privacy Policy — WEC",
  description: "What the Western Entrepreneurship Collective collects on this website, why, and what you can do about it.",
  ...(process.env.NEXT_PUBLIC_SITE_URL ? { alternates: { canonical: PRIVACY_PATH } } : {}),
};

function Email() {
  return <a className="privacy-link" href={`mailto:${PRIVACY_EMAIL}`}>{PRIVACY_EMAIL}</a>;
}

export default function PrivacyPage() {
  return (
    <main className="apply-page">
      <header className="apply-head">
        <Link href="/" className="apply-brand" aria-label="Western Entrepreneurship Collective — home">
          <Logo reversed priority />
        </Link>
        <span className="micro">By Founders, for Founders.</span>
      </header>

      <article className="apply-card privacy">
        <h1>Privacy Policy</h1>
        <p className="privacy-meta">Western Entrepreneurship Collective (WEC)<br />Last updated: {LAST_UPDATED}</p>

        <h2>Who we are</h2>
        <p>WEC is a student club at Western University. This page explains what information we collect on this website, why, and what you can do about it.</p>
        <p>Questions? Email us at <Email />.</p>

        <h2>What we collect</h2>
        <h3>When you join WEC</h3>
        <ul>
          <li>Your name</li>
          <li>Your email</li>
          <li>Your year of study</li>
          <li>Your answers to our questions (what you are building, and the others on the form)</li>
        </ul>
        <h3>When you apply to be an executive</h3>
        <ul>
          <li>Your name</li>
          <li>Your Western email, and a personal email if you give one</li>
          <li>Your phone number</li>
          <li>Your program and year</li>
          <li>The role you are applying for</li>
          <li>Your introduction and answers</li>
          <li>Links you choose to share: LinkedIn, portfolio, resume</li>
        </ul>
        <h3>When you apply to the Content team</h3>
        <ul>
          <li>Your name and Western email</li>
          <li>Your program and year</li>
          <li>Your answers to our questions</li>
          <li>Your resume, as a PDF file</li>
        </ul>
        <h3>If you are a WEC executive with a WEC OS account</h3>
        <ul>
          <li>Your name, email and position</li>
          <li>The work and records you add to WEC OS, such as tasks, comments, meeting notes and files</li>
          <li>A record of important changes you make</li>
          <li>A sign-in cookie, used only inside WEC OS, to keep you signed in</li>
          <li>Every executive is also a member, so your name, Western email and year are on the member list</li>
        </ul>
        <h3>When you visit the site</h3>
        <ul>
          <li>We do not use cookies on the public site.</li>
          <li>We do not use analytics or tracking.</li>
          <li>Our web host (Vercel) keeps standard server logs, which include your IP address, to keep the site running and secure.</li>
        </ul>

        <h2>Why we collect it</h2>
        <ul>
          <li>To add you as a member and contact you about WEC.</li>
          <li>To review your executive or team application and contact you about it.</li>
          <li>To run the club&apos;s executive work in WEC OS, if you have an account.</li>
          <li>Nothing else.</li>
        </ul>

        <h2>Who can see it</h2>
        <ul>
          <li>Only the WEC executive team. In WEC OS, each executive sees only what their role and team allow.</li>
          <li>We never sell your information.</li>
          <li>We never share it with sponsors or anyone outside the executive team.</li>
        </ul>

        <h2>Where it is stored</h2>
        <ul>
          <li>When you join, your answers are stored in our member list with Supabase, in the United States, and a copy is kept in Google Sheets.</li>
          <li>Executive applications are sent to Google Forms and stored in Google Sheets.</li>
          <li>Google may store this information outside Canada.</li>
          <li>WEC OS data is stored with Supabase, in the United States.</li>
          <li>Content team applications and resumes are stored with Supabase, in the United States, in private storage that is never public.</li>
          <li>WEC OS notification and account emails, such as password resets, are sent through Resend, which may process your email address outside Canada.</li>
        </ul>

        <h2>How long we keep it</h2>
        <ul>
          <li><strong>Executive applications:</strong> deleted when that hiring round is finished.</li>
          <li><strong>Content team applications and resumes:</strong> deleted when that hiring round is finished.</li>
          <li><strong>If you are hired:</strong> we keep only your name, your Western email and the role you were hired for, so we can onboard you. The rest of your application is still deleted with the round. We remove this once you are set up.</li>
          <li><strong>Members:</strong> kept for the school year. At the end of each year we email you to renew. If you renew, you stay a member. If you do not, we delete your information.</li>
          <li><strong>WEC OS:</strong> your account is closed when you leave your position. Your name stays on the work you did, because those records carry the club from one year to the next. Ask us if you want something removed.</li>
        </ul>

        <h2>Your choices</h2>
        <p>You can ask us to:</p>
        <ul>
          <li>Show you what we have about you</li>
          <li>Fix anything that is wrong</li>
          <li>Delete your information</li>
        </ul>
        <p>Email <Email />. We will reply within 30 days.</p>

        <h2>Emails from us</h2>
        <p>We only email you about your membership, your application, or your WEC OS account. If we ever start a newsletter, we will ask you first.</p>

        <h2>Changes</h2>
        <p>If we change this policy, we will update the date at the top of this page.</p>
      </article>

      <footer className="apply-foot">
        <Link href="/" className="text-link">
          Explore the rest of the site<Arrow />
        </Link>
      </footer>
    </main>
  );
}
