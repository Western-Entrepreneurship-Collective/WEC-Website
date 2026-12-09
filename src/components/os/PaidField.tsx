"use client";

import { useState } from "react";
import { formatMoney } from "@/lib/os/format";

/** "What you paid", with a line under it that says how much of it comes back as they type. */
export function PaidField({ approved, defaultValue }: { approved: number; defaultValue: string }) {
  const [value, setValue] = useState(defaultValue);
  const paid = Number(value.replace(/[$,\s]/g, ""));
  const typed = value.trim() !== "" && Number.isFinite(paid) && paid > 0;
  const hint = !typed
    ? `Approved: ${formatMoney(approved)}. You get back what you paid, up to ${formatMoney(approved)}.`
    : paid > approved
      ? `You paid ${formatMoney(paid)} and ${formatMoney(approved)} was approved, so you get back ${formatMoney(approved)}.`
      : `You paid ${formatMoney(paid)} and ${formatMoney(approved)} was approved, so you get back ${formatMoney(paid)}.`;
  return (
    <label className="os-field">
      <span>What you paid</span>
      <input name="actual" inputMode="decimal" autoComplete="off" defaultValue={defaultValue} onChange={e => setValue(e.target.value)} required />
      <small aria-live="polite" data-testid="payback-line">{hint}</small>
    </label>
  );
}
