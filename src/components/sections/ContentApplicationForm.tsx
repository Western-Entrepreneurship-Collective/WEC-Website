"use client";

/**
 * WEC Content team applications 2026-27, the applicant's side. A copy of the
 * First Year Rep form (RepApplicationForm.tsx) with these questions and one
 * addition: the resume, a PDF upload, on the last stage.
 *
 * Built on the exec application's look and flow (the exec-* classes in
 * src/styles/exec-applications.css): stages along the top, one stage at a
 * time, live word counters, a review page with Edit buttons, and nothing sent
 * until Submit. Every question, limit and check comes from
 * src/lib/contentApplications.ts, the same file the server route checks against.
 *
 * Answers live in React state while the tab is open and nowhere else: no
 * localStorage, nothing saved as you go.
 *
 * ⛔ LOCAL PREVIEW. Outside production the form can be filled in even when the
 * server says applications are closed, so the design can be reviewed on a
 * laptop. Submitting still goes through the server, which refuses while
 * closed, so a preview can never send anything anywhere.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Arrow } from "@/components/graphics/DraftGraphics";
import {
  CONTENT_APPLICATIONS_API, CONTENT_STAGES, HONEYPOT, RESUME_FIELD,
  blankContent, checkContentApplication, checkContentStage, resumeProblem, words,
  type ContentApplication, type ContentErrors, type ContentFieldId, type ContentQuestion,
} from "@/lib/contentApplications";
import { CONSENT_ERROR, PRIVACY_CONSENT, PRIVACY_PATH } from "@/lib/privacy";

const REVIEW = CONTENT_STAGES.length + 1;
const PREVIEW = process.env.NODE_ENV !== "production";

type Status = "idle" | "sending" | "sent" | "unconfirmed" | "unconsented" | "failed" | "limited" | "closed";

const errorId = (id: string) => `content-error-${id}`;

function Field({ q, error, children }: { q: ContentQuestion; error?: string; children: ReactNode }) {
  return (
    <div className="exec-field">
      <label htmlFor={q.id}>{q.label}{q.req ? <span className="exec-req" aria-hidden="true"> *</span> : <span className="exec-hint"> (optional)</span>}</label>
      {children}
      {error
        ? <em className="exec-error" id={errorId(q.id)}>{error}</em>
        : q.hint ? <span className="exec-hint">{q.hint}</span> : null}
    </div>
  );
}

/** A written answer with a live word counter that turns red past the limit. */
function LongAnswer({ q, value, onChange, error }: {
  q: ContentQuestion; value: string; onChange: (value: string) => void; error?: string;
}) {
  const n = words(value);
  const max = q.max ?? 0;
  const over = max > 0 && n > max;
  return (
    <div className="exec-field exec-long">
      <label htmlFor={q.id}>{q.label}{q.req ? <span className="exec-req" aria-hidden="true"> *</span> : <span className="exec-hint"> (optional)</span>}</label>
      {q.hint ? <span className="exec-hint">{q.hint}</span> : null}
      <textarea id={q.id} name={q.id} rows={max > 120 ? 7 : 4} value={value} onChange={e => onChange(e.target.value)}
                aria-invalid={!!error} aria-describedby={error ? errorId(q.id) : `${q.id}-count`} />
      <div className="exec-count">
        {error ? <em className="exec-error" id={errorId(q.id)}>{error}</em> : <span />}
        {max ? <span id={`${q.id}-count`} className={`exec-words${over ? " is-over" : ""}`}>{n} / {max} words</span> : <span />}
      </div>
    </div>
  );
}

export function ContentApplicationForm() {
  const [step, setStep] = useState(1);
  const [v, setV] = useState<ContentApplication>(blankContent);
  const [err, setErr] = useState<ContentErrors>({});
  const [confirmed, setConfirmed] = useState(false);
  // ⛔ Unticked on purpose. Nothing is sent until it is ticked, and the server
  // refuses an application without it. See src/lib/privacy.ts.
  const [agreed, setAgreed] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [trap, setTrap] = useState("");
  const [resume, setResume] = useState<File | null>(null);
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<boolean | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    let alive = true;
    fetch(CONTENT_APPLICATIONS_API, { headers: { Accept: "application/json" }, cache: "no-store" })
      .then(r => r.json())
      .then(d => { if (alive) setOpen(d?.connected === true && d?.ready === true); })
      .catch(() => { if (alive) setOpen(false); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    window.scrollTo(0, 0);
    const current = rootRef.current?.querySelector<HTMLElement>(".exec-step.is-on");
    const strip = current?.closest("ol");
    if (current && strip) strip.scrollLeft = current.offsetLeft - strip.offsetLeft - 24;
    headingRef.current?.focus({ preventScroll: true });
  }, [step, status]);

  function set(id: ContentFieldId) {
    return (value: string) => {
      setV(prev => ({ ...prev, [id]: value }));
      setErr(prev => {
        if (!prev[id]) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
    };
  }

  function jumpToFirstProblem() {
    requestAnimationFrame(() => {
      const first = rootRef.current?.querySelector<HTMLElement>('[aria-invalid="true"], .exec-err-top');
      if (!first) return;
      first.scrollIntoView({ block: "center", behavior: "smooth" });
      first.focus({ preventScroll: true });
    });
  }

  function go(at: number) { moved.current = true; setStep(at); }

  function next() {
    const problems = checkContentStage(CONTENT_STAGES[step - 1], v);
    if (step === CONTENT_STAGES.length) {
      const fileProblem = resumeProblem(resume);
      if (fileProblem) problems.resume = fileProblem;
    }
    setErr(problems);
    if (Object.keys(problems).length) { jumpToFirstProblem(); return; }
    if (editing) { setEditing(false); go(REVIEW); return; }
    go(step + 1);
  }

  function back() { setErr({}); go(step - 1); }

  async function submit() {
    if (status === "sending") return;
    const problems = checkContentApplication(v);
    const fileProblem = resumeProblem(resume);
    if (fileProblem) problems.resume = fileProblem;
    setErr(problems);
    if (Object.keys(problems).length) { setStatus("idle"); jumpToFirstProblem(); return; }
    if (!confirmed) { setStatus("unconfirmed"); return; }
    if (!agreed) { setStatus("unconsented"); return; }
    setStatus("sending");
    try {
      const body = new FormData();
      body.set("application", JSON.stringify({ ...v, [HONEYPOT]: trap, [PRIVACY_CONSENT]: agreed }));
      if (resume) body.set(RESUME_FIELD, resume, resume.name);
      const response = await fetch(CONTENT_APPLICATIONS_API, { method: "POST", body });
      const data = await response.json().catch(() => ({}));
      // "You're in" is only ever said after the server said it was saved.
      if (response.ok && data?.ok) { moved.current = true; setStatus("sent"); return; }
      if (data?.error === "invalid" && data.errors) {
        setErr(data.errors); setStatus("idle"); jumpToFirstProblem(); return;
      }
      if (data?.error === "too_large") {
        setErr({ resume: "Your resume is over 4 MB. Save it as a smaller PDF and try again." }); setStatus("idle"); jumpToFirstProblem(); return;
      }
      setStatus(data?.error === "not_connected" ? "closed" : data?.error === "rate_limited" ? "limited"
        : data?.error === "consent_required" ? "unconsented" : "failed");
    } catch {
      setStatus("failed");
    }
  }

  if (status === "sent") {
    return (
      <div className="exec-card exec-done" role="status" ref={rootRef}>
        <h1 ref={headingRef} tabIndex={-1}>You&rsquo;re in.</h1>
        <p>
          Thanks for applying to the WEC Content team. We read every application and reply to your Western email.
        </p>
        <dl className="exec-done-rows">
          <div><dt>Applied as</dt><dd>{v.name}</dd></div>
          <div><dt>We&rsquo;ll reply to</dt><dd>{v.westernEmail}</dd></div>
        </dl>
        <Link className="exec-btn exec-btn-primary" href="/">Back to the site<Arrow /></Link>
      </div>
    );
  }

  const usable = open === true || PREVIEW;
  const errorCount = Object.keys(err).length;
  const pct = Math.round((step - 1) / (REVIEW - 1) * 100);
  const stage = step < REVIEW ? CONTENT_STAGES[step - 1] : null;

  return (
    <div className="exec-card" ref={rootRef}>
      <div className="exec-hp" aria-hidden="true">
        <label>Leave this empty
          <input type="text" name={HONEYPOT} id={HONEYPOT} tabIndex={-1} autoComplete="off"
                 data-lpignore="true" data-1p-ignore="true" data-form-type="other"
                 value={trap} onChange={e => setTrap(e.target.value)} />
        </label>
      </div>

      {open === false && PREVIEW ? (
        <div className="exec-note" role="status">
          <p><strong>Local preview.</strong> Applications are not switched on, so Submit will not send anything. Fill it in to see how it works.</p>
        </div>
      ) : null}
      {open === false && !PREVIEW ? (
        <div className="exec-note is-bad" role="status">
          <p><strong>Applications are not open yet.</strong> The questions below are shown so you know what to expect. Check back soon.</p>
        </div>
      ) : null}
      {open === null ? (
        <div className="exec-note" role="status"><p>Checking whether applications are open...</p></div>
      ) : null}

      <ol className="exec-steps" aria-label="Application stages">
        {[...CONTENT_STAGES.map(s => s.title), "Review"].map((t, i) => {
          const at = i + 1;
          return (
            <li key={t}>
              <button type="button" className={`exec-step${step === at ? " is-on" : step > at ? " is-past" : ""}`}
                      disabled={step <= at} onClick={() => { if (step > at) { setErr({}); go(at); } }}
                      aria-current={step === at ? "step" : undefined}>
                <span className="exec-step-t">{t}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="exec-progress" aria-hidden="true"><div style={{ width: `${pct}%` }} /></div>
      <p className="micro exec-stage-count">Stage {step} of {REVIEW}</p>

      <h1 ref={headingRef} tabIndex={-1}>{stage ? stage.heading : "Review your application."}</h1>
      <p className="exec-sub">{stage ? stage.sub : "Check everything below, then submit. You can still edit any section."}</p>

      <fieldset className="exec-fs" disabled={!usable}>
        {stage ? stageFields(stage.qs) : reviewStep()}

        <div className="exec-actions">
          {step < REVIEW ? (
            <button type="button" className="exec-btn exec-btn-primary" onClick={next}>
              {editing ? "Back to review" : step === REVIEW - 1 ? "Review application" : "Continue"}<Arrow />
            </button>
          ) : (
            <button type="button" className="exec-btn exec-btn-primary" onClick={submit} disabled={status === "sending"}>
              {status === "sending" ? "Sending..." : "Submit application"}<Arrow />
            </button>
          )}
          {step > 1 ? <button type="button" className="exec-btn exec-btn-ghost" onClick={back}>Back</button> : null}
          <span className="exec-actions-hint">
            {errorCount
              ? `${errorCount} ${errorCount === 1 ? "answer needs" : "answers need"} fixing`
              : "Nothing is sent until you submit"}
          </span>
        </div>
      </fieldset>

      {step === 1 ? (
        <div className="exec-note">
          <p>About 10 minutes. Have your resume ready as a PDF. Your answers are not saved as you go, so finish in one sitting and keep this tab open.</p>
        </div>
      ) : null}
    </div>
  );

  function resumeField() {
    const error = err.resume;
    return (
      <div className="exec-field" key="resume">
        <label htmlFor="resume">Resume<span className="exec-req" aria-hidden="true"> *</span></label>
        <input id="resume" name="resume" type="file" accept="application/pdf,.pdf"
               aria-invalid={!!error} aria-describedby={error ? errorId("resume") : "resume-hint"}
               onChange={e => {
                 setResume(e.target.files?.[0] ?? null);
                 setErr(prev => { if (!prev.resume) return prev; const n = { ...prev }; delete n.resume; return n; });
               }} />
        {error
          ? <em className="exec-error" id={errorId("resume")}>{error}</em>
          : <span className="exec-hint" id="resume-hint">{resume ? `Attached: ${resume.name}` : "A PDF, 4 MB at most. Only the reviewers see it."}</span>}
      </div>
    );
  }

  function stageFields(qs: ContentQuestion[]) {
    // A stage of only short fields (About you) sits in the two-column grid. A
    // mixed stage keeps the agreed question order, one field under another.
    if (qs.every(q => q.kind !== "long")) {
      return <div className="exec-stage"><div className="exec-grid">{qs.map(q => shortField(q))}</div></div>;
    }
    return (
      <div className="exec-stage">
        {qs.map(q => q.kind === "long"
          ? <LongAnswer key={q.id} q={q} value={v[q.id]} onChange={set(q.id)} error={err[q.id]} />
          : shortField(q))}
        {step === CONTENT_STAGES.length ? resumeField() : null}
      </div>
    );
  }

  function shortField(q: ContentQuestion) {
    const invalid = !!err[q.id];
    const common = {
      id: q.id, name: q.id, value: v[q.id],
      "aria-invalid": invalid,
      "aria-describedby": invalid ? errorId(q.id) : undefined,
    };
    return (
      <Field key={q.id} q={q} error={err[q.id]}>
        {q.kind === "select" ? (
          <select {...common} onChange={e => set(q.id)(e.target.value)}>
            <option value="">Choose one</option>
            {(q.choices ?? []).map(o => <option key={o} value={o}>{o}</option>)}
          </select>
        ) : (
          <input {...common} onChange={e => set(q.id)(e.target.value)} placeholder={q.placeholder ?? ""}
                 type={q.kind === "email" ? "email" : q.kind === "url" ? "url" : "text"}
                 inputMode={q.kind === "email" ? "email" : q.kind === "url" ? "url" : undefined}
                 autoComplete={q.id === "name" ? "name" : q.kind === "email" ? "email" : "off"} />
        )}
      </Field>
    );
  }

  function reviewStep() {
    return (
      <div className="exec-stage">
        {CONTENT_STAGES.map((s, i) => (
          <div className="exec-review" key={s.key}>
            <div className="exec-review-h">
              <h2>{s.title}</h2>
              <button type="button" className="exec-edit" aria-label={`Edit ${s.title}`}
                      onClick={() => { setEditing(true); setErr({}); go(i + 1); }}>Edit</button>
            </div>
            <dl>
              {s.qs.map(q => (
                <div key={q.id}><dt>{q.label}</dt><dd>{v[q.id] || "Not answered"}</dd></div>
              ))}
              {i === CONTENT_STAGES.length - 1 ? <div><dt>Resume</dt><dd>{resume ? resume.name : "Not attached"}</dd></div> : null}
            </dl>
          </div>
        ))}

        <label className="exec-confirm">
          <input type="checkbox" checked={confirmed}
                 onChange={e => { setConfirmed(e.target.checked); if (status === "unconfirmed") setStatus("idle"); }} />
          <span>I confirm that the information in this application is accurate.</span>
        </label>

        <label className="exec-confirm">
          <input type="checkbox" checked={agreed}
                 onChange={e => { setAgreed(e.target.checked); if (status === "unconsented") setStatus("idle"); }} />
          <span>
            I have read the <Link className="privacy-link" href={PRIVACY_PATH}>privacy policy</Link> and agree to WEC
            collecting and using this application and resume as it describes. Only the reviewers read them.
          </span>
        </label>

        {status === "unconsented" ? <p className="exec-err-top" role="alert">{CONSENT_ERROR}</p> : null}
        {status === "unconfirmed" ? (
          <p className="exec-err-top" role="alert">Please tick the box above to confirm your application is accurate.</p>
        ) : null}
        {status === "failed" ? (
          <div className="exec-note is-bad" role="alert"><p>
            <strong>That didn&rsquo;t go through.</strong> Nothing was submitted and every answer above is still here. Press Submit again in a moment.
          </p></div>
        ) : null}
        {status === "limited" ? (
          <div className="exec-note is-bad" role="alert"><p>
            <strong>Too many tries from this connection.</strong> Nothing was submitted. Wait ten minutes, then press Submit again.
          </p></div>
        ) : null}
        {status === "closed" ? (
          <div className="exec-note is-bad" role="alert"><p>
            <strong>{PREVIEW ? "Local preview: nothing was sent." : "Applications are not open yet."}</strong>{" "}
            {PREVIEW ? "Submissions are switched off here. This is the end of the walkthrough." : "Nothing was submitted. Your answers are still here, so keep this tab open."}
          </p></div>
        ) : null}
        {errorCount ? (
          <p className="exec-err-top" role="alert">
            Some answers still need fixing. Use the Edit buttons above to go back to them. Nothing has been sent.
          </p>
        ) : null}
      </div>
    );
  }
}
