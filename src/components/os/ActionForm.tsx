"use client";

import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import type { ActionResult } from "@/lib/os/types";

type Action = (state: ActionResult, formData: FormData) => Promise<ActionResult>;

export function SubmitButton({ children, variant = "primary", name, value, skipValidation }: { children: React.ReactNode; variant?: "primary" | "ghost" | "danger"; name?: string; value?: string; skipValidation?: boolean }) {
  const { pending } = useFormStatus();
  return <button type="submit" className={`os-btn os-btn-${variant}`} disabled={pending} name={name} value={value} formNoValidate={skipValidation}>{children}</button>;
}

/** Every write in WEC OS: error shown in place, native dialog for anything destructive. */
export function ActionForm({ action, children, className, confirm, resetOnSuccess, keepOnError, ariaLabel }: {
  action: Action; children: React.ReactNode; className?: string; confirm?: string; resetOnSuccess?: boolean; keepOnError?: boolean; ariaLabel?: string;
}) {
  const [state, formAction] = useActionState(action, null);
  const formRef = useRef<HTMLFormElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  // A ref, not state: the dialog's button submits in the same tick it sets this.
  const confirmed = useRef(false);

  // React clears a form once its action finishes. For a form someone filled in, a refusal
  // should leave what they typed, so the values taken at submit are put back.
  const typed = useRef<FormData | null>(null);

  useEffect(() => {
    if (resetOnSuccess && state?.ok) formRef.current?.reset();
    const form = formRef.current;
    if (keepOnError && state?.error && form && typed.current) {
      for (const [name, value] of typed.current) {
        const field = form.elements.namedItem(name);
        if (typeof value === "string" && (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) && field.type !== "hidden") field.value = value;
      }
    }
  }, [state, resetOnSuccess, keepOnError]);

  return (
    <form
      ref={formRef}
      action={formAction}
      className={className}
      aria-label={ariaLabel}
      onSubmit={event => {
        if (confirm && !confirmed.current) {
          event.preventDefault();
          dialogRef.current?.showModal();
        } else if (keepOnError) typed.current = new FormData(event.currentTarget);
        confirmed.current = false;
      }}
    >
      {children}
      {state?.error ? <p className="os-form-error" role="alert">{state.error}</p> : null}
      {state?.ok && state.message ? <p className="os-form-ok" role="status">{state.message}</p> : null}
      {confirm ? (
        <dialog ref={dialogRef} className="os-dialog">
          <p>{confirm}</p>
          <div className="os-row">
            <button type="button" className="os-btn os-btn-ghost" onClick={() => dialogRef.current?.close()}>Cancel</button>
            <button type="button" className="os-btn os-btn-danger" onClick={() => {
              dialogRef.current?.close();
              confirmed.current = true;
              formRef.current?.requestSubmit();
            }}>Yes, continue</button>
          </div>
        </dialog>
      ) : null}
    </form>
  );
}
