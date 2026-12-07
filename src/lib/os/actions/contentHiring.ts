"use server";
import { CONTENT_NOTES_MAX, CONTENT_STATUSES } from "@/lib/contentReview";
import { removeContentResumes } from "@/lib/contentApplicationsServer";
import { rpc } from "../supabase";
import { Invalid, bool, dateTime, uuid } from "../validate";
import { run } from "./run";
import type { ActionResult } from "../types";

// Every check that matters is in the database: each api.content_* function
// refuses anyone without content_hiring.review.

export const saveContentReview = async (_: ActionResult, fd: FormData) =>
  run(() => {
    const status = String(fd.get("status") ?? "");
    if (!(status in CONTENT_STATUSES)) throw new Invalid("Pick a status.");
    const rawRating = String(fd.get("rating") ?? "");
    const rating = rawRating ? Number(rawRating) : null;
    if (rating !== null && !(Number.isInteger(rating) && rating >= 1 && rating <= 5)) throw new Invalid("The rating is 1 to 5.");
    const notes = String(fd.get("notes") ?? "").trim();
    if (notes.length > CONTENT_NOTES_MAX) throw new Invalid(`Keep the notes under ${CONTENT_NOTES_MAX} characters.`);
    return rpc("content_set_review", {
      p_id: uuid(fd, "id"), p_status: status, p_rating: rating, p_notes: notes,
      p_interview_at: dateTime(fd, "interview_at", { label: "Interview time" }),
    });
  }, "Saved.");

export const setContentOpen = async (_: ActionResult, fd: FormData) => {
  const open = bool(fd, "open");
  return run(() => rpc("content_set_open", { p_open: open }),
    open ? "The form is open. New applications are coming in again." : "The form is closed. No new applications can be sent.");
};

// Deletes every application of the round, then their resumes from storage.
export async function closeContentRound(_: ActionResult, fd: FormData): Promise<ActionResult> {
  if (String(fd.get("confirm") ?? "").trim() !== "DELETE") return { ok: false, error: "Type DELETE to confirm." };
  let paths: string[] = [];
  const r = await run(async () => { paths = await rpc<string[]>("content_close_round"); });
  if (!r.ok) return r;
  const failed = await removeContentResumes(paths).catch(() => paths.length);
  if (failed) {
    console.error("[os] content round closed, resume delete failed", failed);
    return { ok: true, message: `Round closed. ${paths.length} applications deleted, but ${failed} resume files could not be removed. Tell the VP Tech & Ops.` };
  }
  return { ok: true, message: `Round closed. ${paths.length} applications and their resumes deleted, and the form is closed.` };
}
