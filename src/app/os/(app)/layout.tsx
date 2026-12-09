import Link from "next/link";
import { redirect } from "next/navigation";
import { logout } from "@/lib/os/actions/auth";
import { Shell, type NavItem } from "@/components/os/Shell";
import { Person } from "@/components/os/ui";
import { supabaseEnv } from "@/lib/os/config";
import { can, displayName, requireMe } from "@/lib/os/dal";
import { RpcError, createClient, rpc } from "@/lib/os/supabase";
import { CONTENT_HIRING_PATH, CONTENT_HIRING_PERMISSION } from "@/lib/contentReview";
import { HIRES_PATH, HIRES_PERMISSION } from "@/lib/hires";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  if (!supabaseEnv()) redirect("/os/login");
  const me = await requireMe();
  const supabase = await createClient();
  const hiresContent = can(me, CONTENT_HIRING_PERMISSION);
  const [{ count }, reviewsApplications, contentTab] = await Promise.all([
    supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
    // Only the First Year Rep hiring reviewers get the Applications tab. If the
    // reviews migration is not in the database yet, the tab stays hidden rather
    // than taking every WEC OS page down with it.
    rpc<boolean>("rep_is_reviewer").catch((error: unknown) => {
      // PGRST202: the function is not in the database yet. Anything else is a real
      // failure and is logged, though the tab still just hides.
      if (!(error instanceof RpcError && error.code === "PGRST202")) console.error("[os] rep_is_reviewer failed", (error as RpcError)?.code);
      return false;
    }),
    // Content hiring: the tab hides once the round is over (form closed, no one
    // left). Missing function or any failure: hidden, never an error page.
    hiresContent ? rpc<boolean>("content_nav").catch(() => false) : Promise.resolve(false),
  ]);
  const nav: NavItem[] = [
    { href: "/os", label: "My tasks" },
    { href: "/os/projects", label: "Projects" },
    { href: "/os/events", label: "Events" },
    { href: "/os/teams", label: "Teams" },
    { href: "/os/calendar", label: "Calendar" },
    { href: "/os/finance", label: "Expenses" },
    ...(reviewsApplications ? [{ href: "/os/applications", label: "Applications" }] : []),
    ...(contentTab ? [{ href: CONTENT_HIRING_PATH, label: "Content hiring" }] : []),
    // The VP Operations seat: everyone hired, waiting to be onboarded.
    ...(can(me, HIRES_PERMISSION) ? [{ href: HIRES_PATH, label: "New hires" }] : []),
    ...(can(me, "overview.view") ? [{ href: "/os/overview", label: "Team overview" }] : []),
    ...(can(me, "members.view") ? [{ href: "/os/members", label: "Members" }] : []),
    ...(me.is_president ? [{ href: "/os/president", label: "All of WEC" }] : []),
    ...(me.is_admin ? [{ href: "/os/admin", label: "Admin" }] : []),
  ];
  return (
    <Shell
      nav={nav}
      inbox={count ?? 0}
      me={(
        <details className="os-me-menu">
          <summary><Person name={displayName(me)} title={me.positions.map(p => p.title).join(", ") || (me.is_admin ? "System Administrator" : "No position yet")} /></summary>
          <div>
            <Link href="/os/profile">Your profile</Link>
            <Link href="/os/sops">SOP library</Link>
            <Link href="/os/meetings">Meeting notes</Link>
            {/* With the tab hidden between rounds, this is the way back in to reopen the form. */}
            {hiresContent && !contentTab ? <Link href={CONTENT_HIRING_PATH}>Content hiring (closed)</Link> : null}
            <form action={logout}><button type="submit">Sign out</button></form>
          </div>
        </details>
      )}
    >
      {children}
    </Shell>
  );
}
