"use server";
import { redirect } from "next/navigation";
import { createServiceClient } from "../admin";
import { rpc } from "../supabase";
import { date, Invalid, money, optional, text, uuid } from "../validate";
import { run } from "./run";
import type { ActionResult } from "../types";

const expected = (fd: FormData) => optional(fd, "expected");

const decisionOf = <T extends string>(fd: FormData, allowed: readonly T[], message: string): T => {
  const value = optional(fd, "decision", 20);
  if (!allowed.includes(value as T)) throw new Invalid(message);
  return value as T;
};

export async function saveExpenseRequest(_: ActionResult, fd: FormData): Promise<ActionResult> {
  // The id is read inside run(), so a bad one comes back as a message instead of an error page.
  let id: string | null = null;
  let saved: string | null = null;
  const r = await run(async () => {
    id = optional(fd, "id") ? uuid(fd, "id") : null;
    saved = await rpc<string>("save_expense_request", {
      p_id: id, p_event: uuid(fd, "event"), p_item: text(fd, "item", { max: 160, label: "What you are buying" }),
      p_reason: optional(fd, "reason", 2000) ?? "", p_amount: money(fd, "amount", { label: "The estimate" }), p_expected: expected(fd),
    });
  }, "Changes saved.");
  if (!r.ok || id) return r;
  redirect(`/os/finance/${saved}`);
}

export const withdrawExpenseRequest = async (_: ActionResult, fd: FormData): Promise<ActionResult> =>
  run(() => rpc("withdraw_expense_request", { p_id: uuid(fd, "id"), p_expected: expected(fd) }), "Request withdrawn.");

export const decideExpenseRequest = async (_: ActionResult, fd: FormData): Promise<ActionResult> =>
  run(async () => {
    const decision = decisionOf(fd, ["approved", "rejected"], "Choose approve or reject.");
    const approve = decision === "approved";
    await rpc("decide_expense_request", {
      p_id: uuid(fd, "id"), p_decision: decision,
      p_amount: approve ? money(fd, "amount", { label: "The approved amount" }) : null, p_note: optional(fd, "note", 2000) ?? "", p_expected: expected(fd),
    });
  }, "Decision saved.");

export const submitReimbursement = async (_: ActionResult, fd: FormData): Promise<ActionResult> =>
  run(() => rpc("submit_reimbursement", {
    p_id: uuid(fd, "id"), p_actual: money(fd, "actual", { label: "What you paid" }), p_purchased_on: date(fd, "purchased_on", "The purchase date"),
    p_no_receipt_reason: optional(fd, "no_receipt_reason", 1000) ?? "", p_expected: expected(fd),
  }), "Sent for review.");

export const decideReimbursement = async (_: ActionResult, fd: FormData): Promise<ActionResult> =>
  run(() => rpc("decide_reimbursement", {
    p_id: uuid(fd, "id"), p_decision: decisionOf(fd, ["approved", "returned", "rejected"], "Choose approve, send back or reject."), p_note: optional(fd, "note", 2000) ?? "", p_expected: expected(fd),
  }), "Decision saved.");

export const markReimbursed = async (_: ActionResult, fd: FormData): Promise<ActionResult> =>
  run(() => rpc("mark_reimbursed", { p_id: uuid(fd, "id"), p_note: optional(fd, "note", 2000) ?? "", p_expected: expected(fd) }), "Marked as paid back.");

export const setEventBudget = async (_: ActionResult, fd: FormData): Promise<ActionResult> =>
  run(() => rpc("set_event_budget", {
    p_event: uuid(fd, "event"), p_amount: money(fd, "amount", { label: "The budget", allowZero: true }), p_note: optional(fd, "note", 1000) ?? "",
  }), "Budget saved.");

export const removeExpenseReceipt = async (_: ActionResult, fd: FormData): Promise<ActionResult> =>
  run(async () => {
    const path = await rpc<string>("remove_expense_receipt", { p_attachment: uuid(fd, "attachment") });
    const { error } = await createServiceClient().storage.from("os-attachments").remove([path]);
    if (error) console.error("Could not delete a stored expense receipt.");
  });
