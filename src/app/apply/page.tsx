import { redirect } from "next/navigation";
import { LINKS_PATH } from "@/lib/applyRoutes";

/**
 * ⛔ RETIRED 7 Dec 2026 (his order: "retire the old apply"). The chooser that
 * lived here is replaced by /links, which carries joining, every open role and
 * the next event in one place. This address only forwards, so old posters,
 * QR codes and shared links still land somewhere useful.
 *
 * The forms behind it are untouched: /apply/member, /apply/first-year-rep,
 * /apply/content-team. The old chooser is in git history before this change.
 */
export default function ApplyPage() {
  redirect(LINKS_PATH);
}
