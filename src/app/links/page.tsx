import type { Metadata } from "next";
import { connection } from "next/server";
import Link from "next/link";
import { Arrow, Logo } from "@/components/graphics/DraftGraphics";
import { contactEmail } from "@/data/siteContent";
import { CONTENT_APPLICATIONS_PATH, EXEC_APPLICATIONS_PATH, MEMBER_APPLY_PATH, REP_APPLICATIONS_PATH } from "@/lib/applyRoutes";
import { PRIVACY_PATH } from "@/lib/privacy";
import { nextPublicEvent, openRoles } from "@/lib/linksServer";
import "@/styles/links.css";

/**
 * /links: every public WEC link on one page, for the Instagram bio and posters.
 *
 * Sami's order, 4 Dec 2026: Join WEC first, then the next event, Instagram,
 * open roles, Slack, contact, and the site and privacy in small print.
 *
 * Rows that depend on something switch themselves:
 *   Next event  shows the next approved event that has a registration link
 *               (set on the event page in WEC OS). None, no row.
 *   Open roles  read WEC_REP_APPLICATIONS, WEC_CONTENT_APPLICATIONS and WEC_EXEC_APPLICATIONS, the same
 *               switches the forms read. Both off, no row.
 *   Contact     needs NEXT_PUBLIC_WEC_CONTACT_EMAIL, like every other page.
 *
 * ⛔ This page collects nothing. Never link the OS, Docket, the MCP endpoint,
 * the rep interview booking page or internal forms from here.
 */
export const metadata: Metadata = {
  title: "Links — WEC",
  description: "Join the Western Entrepreneurship Collective, find the next event, and every WEC link in one place.",
  ...(process.env.NEXT_PUBLIC_SITE_URL ? { alternates: { canonical: "/links" } } : {}),
  openGraph: {
    title: "WEC — every link in one place",
    description: "Join WEC, find the next event, and follow along.",
    type: "website",
    locale: "en_CA",
  },
};

const INSTAGRAM = "https://www.instagram.com/wec.uwo/";

function eventWhen(iso: string) {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", weekday: "short", month: "short", day: "numeric" }).format(d);
  const time = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", hour: "numeric", minute: "2-digit" }).format(d);
  return `${day} · ${time.replace(/\./g, "").toLowerCase()}`;
}

export default async function LinksPage() {
  await connection();
  const [event, roles] = await Promise.all([nextPublicEvent(), Promise.resolve(openRoles())]);

  return (
    <main className="links-page">
      <header className="links-head">
        <Link href="/" className="links-brand" aria-label="Western Entrepreneurship Collective — home">
          <Logo reversed priority />
        </Link>
        <p className="links-tag">By Founders, for Founders.</p>
        <p className="links-sub">Western&rsquo;s student founder community. Everything we run, in one place.</p>
      </header>

      <div className="links-body">
        <Link href={MEMBER_APPLY_PATH} className="links-main">
          <span className="links-main-text">
            <span className="links-main-title">Join WEC</span>
            <span className="links-main-note">Free for every Western student. Takes a minute.</span>
          </span>
          <Arrow diagonal />
        </Link>

        <ul className="links-list">
          {event ? (
            <li>
              <a className="links-row links-event" href={event.url} target="_blank" rel="noreferrer">
                <span className="links-label">Next event</span>
                <span className="links-title">{event.name}</span>
                <span className="links-note">
                  {eventWhen(event.startsAt)}
                  {event.location ? ` · ${event.location}` : ""}
                </span>
                <span className="links-go">Register<Arrow diagonal /></span>
              </a>
            </li>
          ) : null}

          <li>
            <a className="links-row" href={INSTAGRAM} target="_blank" rel="noreferrer">
              <span className="links-label">Instagram</span>
              <span className="links-title">@wec.uwo</span>
              <span className="links-note">Events, founders and what we are building.</span>
              <span className="links-go" aria-hidden="true"><Arrow diagonal /></span>
            </a>
          </li>

          {roles.rep ? (
            <li>
              <Link className="links-row" href={REP_APPLICATIONS_PATH}>
                <span className="links-label">Open role</span>
                <span className="links-title">Become a First Year Rep</span>
                <span className="links-note">For first-year Western students. About 10 minutes.</span>
                <span className="links-go" aria-hidden="true"><Arrow diagonal /></span>
              </Link>
            </li>
          ) : null}

          {roles.content ? (
            <li>
              <Link className="links-row" href={CONTENT_APPLICATIONS_PATH}>
                <span className="links-label">Open role</span>
                <span className="links-title">Join the Content team</span>
                <span className="links-note">Posts, videos and design. About 10 minutes.</span>
                <span className="links-go" aria-hidden="true"><Arrow diagonal /></span>
              </Link>
            </li>
          ) : null}

          {roles.exec ? (
            <li>
              <Link className="links-row" href={EXEC_APPLICATIONS_PATH}>
                <span className="links-label">Open role</span>
                <span className="links-title">Join the exec team</span>
                <span className="links-note">Applications are open now.</span>
                <span className="links-go" aria-hidden="true"><Arrow diagonal /></span>
              </Link>
            </li>
          ) : null}

          <li>
            <Link className="links-row" href="/slack">
              <span className="links-label">Members</span>
              <span className="links-title">Join the WEC Slack</span>
              <span className="links-note">Announcements, events and introductions.</span>
              <span className="links-go" aria-hidden="true"><Arrow diagonal /></span>
            </Link>
          </li>

          {contactEmail ? (
            <li>
              <a className="links-row" href={`mailto:${contactEmail}`}>
                <span className="links-label">Contact</span>
                <span className="links-title">Email the team</span>
                <span className="links-note">{contactEmail.split("@")[0]}@<wbr />{contactEmail.split("@")[1]}</span>
                <span className="links-go" aria-hidden="true"><Arrow /></span>
              </a>
            </li>
          ) : null}
        </ul>
      </div>

      <footer className="links-foot">
        <Link href="/">joinwec.ca</Link>
        <span aria-hidden="true">·</span>
        <Link href={PRIVACY_PATH}>Privacy</Link>
      </footer>
    </main>
  );
}
