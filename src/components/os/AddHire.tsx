"use client";

import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/os/ActionForm";
import type { ActionResult } from "@/lib/os/types";

type Action = (state: ActionResult, fd: FormData) => Promise<ActionResult>;

/**
 * Add someone hired outside WEC OS. Controlled, so a refused entry (say, a Gmail
 * address) keeps what was typed. The page remounts it (key = number of hires)
 * after a successful add, which clears it.
 */
export function AddHire({ action }: { action: Action }) {
  const [v, setV] = useState({ name: "", western_email: "", role: "", team: "" });
  const field = (key: keyof typeof v) => ({ name: key, value: v[key], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [key]: e.target.value }) });
  return (
    <ActionForm action={action} ariaLabel="Add a hire">
      <div className="os-stack">
        <p className="os-muted">For people hired without a form here, such as an exec picked by the President. They get the same onboarding task.</p>
        <div className="os-form-grid">
          <label className="os-field"><span>Name</span><input {...field("name")} required maxLength={120} autoComplete="off" /></label>
          <label className="os-field"><span>Western email</span><input {...field("western_email")} type="email" required maxLength={120} placeholder="name@uwo.ca" autoComplete="off" /></label>
          <label className="os-field"><span>Role</span><input {...field("role")} required maxLength={80} placeholder="Director of Logistics" autoComplete="off" /></label>
          <label className="os-field"><span>Team</span><input {...field("team")} required maxLength={80} placeholder="Operations" autoComplete="off" /></label>
        </div>
        <div className="os-row"><SubmitButton>Add and make the onboarding task</SubmitButton></div>
      </div>
    </ActionForm>
  );
}

/** Edit a hire's details and the private note. Controlled for the same reason. */
export function EditHire({ action, h }: {
  action: Action; h: { id: string; name: string; western_email: string; role: string; team: string; note: string };
}) {
  const [v, setV] = useState({ name: h.name, western_email: h.western_email, role: h.role, team: h.team, note: h.note });
  const field = (key: keyof typeof v) => ({ name: key, value: v[key], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV({ ...v, [key]: e.target.value }) });
  return (
    <ActionForm action={action} ariaLabel="Edit this hire">
      <input type="hidden" name="id" value={h.id} />
      <div className="os-stack">
        <div className="os-form-grid">
          <label className="os-field"><span>Name</span><input {...field("name")} required maxLength={120} autoComplete="off" /></label>
          <label className="os-field"><span>Western email</span><input {...field("western_email")} type="email" required maxLength={120} autoComplete="off" /></label>
          <label className="os-field"><span>Role</span><input {...field("role")} required maxLength={80} autoComplete="off" /></label>
          <label className="os-field"><span>Team</span><input {...field("team")} required maxLength={80} autoComplete="off" /></label>
        </div>
        <label className="os-field"><span>Note (only you see it)</span>
          <textarea {...field("note")} rows={3} maxLength={1000} placeholder="Anything to remember about their onboarding" />
        </label>
        <div className="os-row"><SubmitButton>Save changes</SubmitButton></div>
      </div>
    </ActionForm>
  );
}
