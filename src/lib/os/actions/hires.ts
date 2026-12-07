"use server";
import { HIRE_NOTE_MAX, HIRE_STEPS } from "@/lib/hires";
import { rpc } from "../supabase";
import { Invalid, bool, text, uuid } from "../validate";
import { run } from "./run";
import type { ActionResult } from "../types";

// Every check that matters is in the database: each api.hire* function refuses
// anyone without hires.manage (the VP Operations seat).

function westernEmail(fd: FormData) {
  const email = text(fd, "western_email", { label: "Western email", max: 120 }).toLowerCase();
  if (!/^[a-z0-9._%+-]+@uwo\.ca$/.test(email)) throw new Invalid("Use their Western email (ending in @uwo.ca).");
  return email;
}

export const addHire = async (_: ActionResult, fd: FormData) =>
  run(() => rpc("hire_add", {
    p_name: text(fd, "name", { label: "Name", max: 120 }),
    p_email: westernEmail(fd),
    p_role: text(fd, "role", { label: "Role", max: 80 }),
    p_team: text(fd, "team", { label: "Team", max: 80 }),
  }), "Added. Their onboarding task is in your tasks.");

export const updateHire = async (_: ActionResult, fd: FormData) =>
  run(() => rpc("hire_update", {
    p_id: uuid(fd, "id"),
    p_name: text(fd, "name", { label: "Name", max: 120 }),
    p_email: westernEmail(fd),
    p_role: text(fd, "role", { label: "Role", max: 80 }),
    p_team: text(fd, "team", { label: "Team", max: 80 }),
    p_note: text(fd, "note", { label: "Note", max: HIRE_NOTE_MAX, required: false }),
  }), "Saved.");

export const setHireStep = async (_: ActionResult, fd: FormData) =>
  run(() => {
    const step = String(fd.get("step") ?? "");
    if (!(step in HIRE_STEPS)) throw new Invalid("Unknown step.");
    return rpc("hire_set_step", { p_id: uuid(fd, "id"), p_step: step, p_done: bool(fd, "done") });
  });

export const removeHire = async (_: ActionResult, fd: FormData) =>
  run(() => rpc("hire_remove", { p_id: uuid(fd, "id") }), "Removed from the list.");
