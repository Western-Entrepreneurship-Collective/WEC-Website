import "server-only";
import { serviceRpc } from "@/lib/os/admin";
import { repApplicationsOn } from "@/lib/repApplicationsServer";
import { contentApplicationsOpen } from "@/lib/contentApplicationsServer";

/**
 * What /links needs from the server, and nothing more.
 *
 * Every read here FAILS QUIET: if WEC OS is not configured, the database is
 * down or the function is missing, the row is simply not shown. A link page
 * is printed on posters and sits in the Instagram bio; it must always render.
 */

export type NextEvent = { name: string; startsAt: string; location: string; url: string };

export async function nextPublicEvent(): Promise<NextEvent | null> {
  // Local preview only: shows a made-up event so the row can be seen without a
  // database. Ignored in production builds, whatever the setting says.
  if (process.env.NODE_ENV !== "production" && process.env.WEC_LINKS_SAMPLE_EVENT === "on") {
    return { name: "Sample event (local preview only)", startsAt: new Date(Date.now() + 6 * 86400000).toISOString(), location: "Entrepreneurship Building", url: "https://example.com/" };
  }
  try {
    const rows = await serviceRpc<{ name: string; starts_at: string; location: string; registration_url: string }[]>(
      "service_next_public_event",
    );
    const r = rows?.[0];
    if (!r || !/^https:\/\/\S+$/.test(r.registration_url)) return null;
    return { name: r.name, startsAt: r.starts_at, location: r.location, url: r.registration_url };
  } catch {
    return null;
  }
}

/** The open application rounds, from the same switches the forms themselves read. */
export async function openRoles() {
  return {
    rep: repApplicationsOn(),
    exec: process.env.WEC_EXEC_APPLICATIONS === "on",
    content: await contentApplicationsOpen(),
  };
}
