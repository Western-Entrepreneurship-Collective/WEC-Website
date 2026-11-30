"use server";
import { INTERVIEW_DECISIONS, INTERVIEW_STATUSES, NOTE_MAX, REVIEW_AREAS } from "@/lib/repReview";
import { rpc } from "../supabase";
import { Invalid, bool, uuid } from "../validate";
import { run } from "./run";
import type { ActionResult } from "../types";

// Every check that matters is in the database (api.rep_save_score and
// api.rep_set_shortlist refuse anyone not on the reviewer list).

export const saveRepScore = async (_: ActionResult, fd: FormData) =>
  run(() => {
    const areas = REVIEW_AREAS.map((area, i) => {
      const raw = String(fd.get(`area-${i}`) ?? "");
      if (!raw) throw new Invalid(`Pick a score for ${area}.`);
      const v = Number(raw);
      if (!Number.isInteger(v) || v < 1 || v > 5) throw new Invalid("Each score is 1 to 5.");
      return v;
    });
    const note = String(fd.get("note") ?? "").trim();
    if (!note) throw new Invalid("Add one line explaining the score before saving.");
    if (note.length > NOTE_MAX) throw new Invalid("Keep the note to one line.");
    return rpc("rep_save_score", { p_id: uuid(fd, "id"), p_areas: areas, p_note: note });
  }, "Score saved.");

export const setRepShortlist = async (_: ActionResult, fd: FormData) =>
  run(() => rpc("rep_set_shortlist", { p_id: uuid(fd, "id"), p_on: bool(fd, "on") }));

// The interview tracker. api.rep_update_interview, api.rep_release and api.rep_promote
// check the reviewer list, the shortlist and every value again. Who interviews and
// when come only from the applicant's booking.

// Only the fields the form sent are changed: a status dropdown saves the status
// alone, the "Email sent" button the status alone, the link box the link alone.
export const updateRepInterview = async (_: ActionResult, fd: FormData) =>
  run(() => {
    const has = (k: string) => fd.has(k);
    const status = has("status") ? String(fd.get("status")) : null;
    const decision = has("decision") ? String(fd.get("decision")) : null;
    if (status !== null && !(status in INTERVIEW_STATUSES)) throw new Invalid("Pick a status.");
    if (decision !== null && !(decision in INTERVIEW_DECISIONS)) throw new Invalid("Pick a decision.");
    const note = has("note") ? String(fd.get("note") ?? "").trim() : null;
    if (note !== null && note.length > NOTE_MAX) throw new Invalid("Keep the note to one line.");
    const url = has("meeting_url") ? String(fd.get("meeting_url") ?? "").trim() : null;
    if (url && !/^https:\/\/\S+$/i.test(url)) throw new Invalid("The meeting link must start with https://");
    return rpc("rep_update_interview", {
      p_id: uuid(fd, "id"), p_status: status, p_decision: decision, p_note: note, p_meeting_url: url,
    });
  }, "Saved.");

// The interviewer can't make it: the slot is removed and the applicant needs to rebook.
export const releaseRep = async (_: ActionResult, fd: FormData) =>
  run(() => rpc("rep_release", { p_id: uuid(fd, "id") }), "Released. Email them to book a new time.");

export const promoteRep = async (_: ActionResult, fd: FormData) =>
  run(() => {
    const reason = String(fd.get("reason") ?? "");
    if (reason !== "declined" && reason !== "not_selected") throw new Invalid("Say why they are leaving the list.");
    return rpc("rep_promote", { p_out: uuid(fd, "out"), p_in: uuid(fd, "in"), p_decision: reason });
  }, "Moved up.");

// Deletes every application, score, shortlist place and interview record of the
// round. The page asks for confirmation before this runs.
export async function closeRepRound(_: ActionResult, fd: FormData): Promise<ActionResult> {
  if (String(fd.get("confirm") ?? "").trim() !== "DELETE") return { ok: false, error: "Type DELETE to confirm." };
  let deleted = 0;
  const r = await run(async () => { deleted = await rpc<number>("rep_close_round"); });
  return r.ok ? { ok: true, message: `Round closed. ${deleted} applications deleted, with their scores, the shortlist and the interview records.` } : r;
}
