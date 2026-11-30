"use client";

/**
 * First Year Rep interview booking, the applicant's side
 * (/apply/first-year-rep/interview). His flow, 30 Nov 2026:
 *   1. the email they applied with and their last name
 *   2. a day and a time
 *   3. their details again, then "Book interview"
 *   4. "You're booked. You'll get an email with the meeting link soon."
 * Coming back with the same email shows their booking, to change or cancel it
 * (not inside 3 hours of the interview).
 *
 * Same look as the application form (the exec-* classes). Nothing is stored in the
 * browser. ⛔ WEC OS sends the applicant nothing: the interviewer emails the link.
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Arrow } from "@/components/graphics/DraftGraphics";
import { REP_BOOKING_API } from "@/lib/applyRoutes";
import "@/styles/rep-booking.css";

export type BookingMe = {
  name: string; program: string; year: string; email: string;
  open: boolean; booked_at: string | null; can_change: boolean;
};
export type BookingReply = { status: number; data: Record<string, unknown> | null };
/** The call to the server; the local preview swaps in a pretend one. */
export type BookingApi = (body: Record<string, unknown>) => Promise<BookingReply>;

const liveApi: BookingApi = async body => {
  const response = await fetch(REP_BOOKING_API, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body), cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  return { status: response.status, data };
};

const TZ = "America/Toronto";
const dayKey = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const dayLabel = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, weekday: "long", month: "long", day: "numeric" }).format(new Date(iso));
const dayShort = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, weekday: "short" }).format(new Date(iso));
const dayNum = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, month: "short", day: "numeric" }).format(new Date(iso));
const timeLabel = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const whenLabel = (iso: string) => `${dayLabel(iso)} at ${timeLabel(iso)}`;

/** A calendar file for their own calendar. No meeting link: that comes by email. */
function icsHref(iso: string) {
  const start = new Date(iso), end = new Date(start.getTime() + 30 * 60000);
  const z = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//WEC//Rep interview//EN", "BEGIN:VEVENT",
    `UID:${z(start)}-wec-rep-interview`, `DTSTAMP:${z(new Date())}`, `DTSTART:${z(start)}`, `DTEND:${z(end)}`,
    "SUMMARY:WEC First Year Rep interview",
    "DESCRIPTION:30 minutes. The meeting link comes by email from your interviewer.",
    "END:VEVENT", "END:VCALENDAR",
  ];
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(lines.join("\r\n"))}`;
}

type Step = "signin" | "booked" | "pick" | "confirm" | "done";

export function RepInterviewBooking({ api = liveApi, preview = false }: { api?: BookingApi; preview?: boolean }) {
  const [open, setOpen] = useState<boolean | null>(preview ? true : null);
  const [step, setStep] = useState<Step>("signin");
  const [email, setEmail] = useState("");
  const [last, setLast] = useState("");
  const [trap, setTrap] = useState("");
  const [me, setMe] = useState<BookingMe | null>(null);
  const [times, setTimes] = useState<string[]>([]);
  const [day, setDay] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (preview) return;
    let alive = true;
    fetch(REP_BOOKING_API, { headers: { Accept: "application/json" }, cache: "no-store" })
      .then(r => r.json()).then(d => { if (alive) setOpen(d?.open === true); })
      .catch(() => { if (alive) setOpen(false); });
    return () => { alive = false; };
  }, [preview]);

  useEffect(() => { headingRef.current?.focus(); }, [step]);

  const who = { email, lastName: last, website: trap };
  const fail = (r: BookingReply) => {
    const msg = typeof r.data?.message === "string" ? r.data.message : null;
    if (r.status === 404) return "We could not find a shortlisted application with that email and last name. Use the Western email you applied with.";
    if (r.status === 429) return "Too many tries. Wait ten minutes and try again.";
    if (r.status === 503) return "Interview booking is not open right now.";
    return msg ?? "Something went wrong on our side. Try again in a minute.";
  };

  async function loadTimes(keepError = false) {
    const r = await api({ action: "times", ...who });
    if (r.status !== 200) { setError(fail(r)); return; }
    const list = (r.data?.times as string[]) ?? [];
    setTimes(list);
    if (!keepError) setError(null);
    const firstDay = list[0] ? dayKey(list[0]) : null;
    setDay(d => (d && list.some(t => dayKey(t) === d) ? d : firstDay));
    setChosen(null);
    setStep("pick");
  }

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await api({ action: "lookup", ...who });
      if (r.status !== 200) { setError(fail(r)); return; }
      const found = r.data?.me as BookingMe;
      setMe(found);
      if (found.booked_at) setStep("booked");
      else if (!found.open) setError("Interview booking has closed.");
      else await loadTimes();
    } catch { setError("We could not reach the server. Check your connection and try again."); }
    finally { setBusy(false); }
  }

  async function book() {
    if (!chosen) return;
    setBusy(true); setError(null);
    try {
      const r = await api({ action: "book", ...who, startsAt: chosen });
      if (r.status === 200) {
        setMe(m => m ? { ...m, booked_at: chosen, can_change: true } : m);
        setStep("done");
        return;
      }
      setError(fail(r));
      if (r.status === 409 || r.status === 422) {
        // Their own booking may now be inside 3 hours: show it, not a picker that cannot work.
        const again = await api({ action: "lookup", ...who });
        const fresh = again.status === 200 ? (again.data?.me as BookingMe) : null;
        if (fresh?.booked_at && !fresh.can_change) { setMe(fresh); setStep("booked"); return; }
        // Taken or too soon: show the times as they are now.
        await loadTimes(true);
      }
    } catch { setError("We could not reach the server. Check your connection and try again."); }
    finally { setBusy(false); }
  }

  async function cancel() {
    if (!window.confirm("Cancel your interview? Your time goes back to the open list.")) return;
    setBusy(true); setError(null);
    try {
      const r = await api({ action: "cancel", ...who });
      if (r.status !== 200) { setError(fail(r)); return; }
      setMe(m => m ? { ...m, booked_at: null } : m);
      setTimes([]);
      setStep("pick");
      await loadTimes();
    } catch { setError("We could not reach the server. Check your connection and try again."); }
    finally { setBusy(false); }
  }

  const days = Array.from(new Map(times.map(t => [dayKey(t), t])).entries());
  const dayTimes = times.filter(t => dayKey(t) === day);
  const errorBox = error ? <p className="exec-err-top" role="alert">{error}</p> : null;

  if (open === null) {
    return <div className="exec-card"><div className="exec-note" role="status"><p>Checking whether booking is open...</p></div></div>;
  }
  if (open === false) {
    return (
      <div className="exec-card">
        <h1 ref={headingRef} tabIndex={-1}>Interview booking is not open.</h1>
        <p className="exec-sub">If you were sent this link, check back soon or reply to the email it came in.</p>
      </div>
    );
  }

  if (step === "signin") {
    return (
      <form className="exec-card" onSubmit={signIn} noValidate>
        <div className="exec-hp" aria-hidden="true">
          <label>Leave this empty<input type="text" name="website" tabIndex={-1} autoComplete="off" value={trap} onChange={e => setTrap(e.target.value)} /></label>
        </div>
        <p className="micro exec-stage-count">Step 1 of 3</p>
        <h1 ref={headingRef} tabIndex={-1}>Book your interview.</h1>
        <p className="exec-sub">For First Year Rep applicants on the interview list. Enter the Western email you applied with and your last name.</p>
        <div className="exec-stage">
          <div className="exec-grid">
            <div className="exec-field">
              <label htmlFor="bk-email">Western email</label>
              <input id="bk-email" type="email" inputMode="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@uwo.ca" required />
            </div>
            <div className="exec-field">
              <label htmlFor="bk-last">Last name</label>
              <input id="bk-last" autoComplete="family-name" value={last} onChange={e => setLast(e.target.value)} required />
            </div>
          </div>
        </div>
        {errorBox}
        <div className="exec-actions">
          <button type="submit" className="exec-btn exec-btn-primary" disabled={busy || !email.trim() || last.trim().length < 2}>
            {busy ? "Checking..." : "Continue"}<Arrow />
          </button>
        </div>
        <div className="exec-note"><p>Interviews are 30 minutes, online. Book at least 3 hours ahead. Booking closes Friday, December 11.</p></div>
      </form>
    );
  }

  if (step === "booked" && me?.booked_at) {
    return (
      <div className="exec-card exec-done">
        <h1 ref={headingRef} tabIndex={-1}>You&rsquo;re booked.</h1>
        <p>Your interview is on <strong>{whenLabel(me.booked_at)}</strong> (Toronto time). The meeting link comes by email from your interviewer.</p>
        {errorBox}
        {me.can_change ? (
          <div className="exec-actions">
            <button type="button" className="exec-btn exec-btn-primary" onClick={() => { setBusy(true); loadTimes().finally(() => setBusy(false)); }} disabled={busy}>Change time<Arrow /></button>
            <button type="button" className="exec-btn exec-btn-ghost" onClick={cancel} disabled={busy}>Cancel interview</button>
          </div>
        ) : (
          <div className="exec-note"><p>It is less than 3 hours away, so it can no longer be changed here. If something came up, reply to your interviewer&rsquo;s email.</p></div>
        )}
      </div>
    );
  }

  if (step === "pick") {
    return (
      <div className="exec-card">
        <p className="micro exec-stage-count">Step 2 of 3</p>
        <h1 ref={headingRef} tabIndex={-1}>{me?.booked_at ? "Pick a new time." : "Pick a time."}</h1>
        <p className="exec-sub">30 minutes, online. All times are Toronto time.{me?.booked_at ? ` You are booked for ${whenLabel(me.booked_at)} until you pick a new one.` : ""}</p>
        {errorBox}
        {times.length === 0 && !error ? (
          <div className="exec-note is-bad"><p><strong>No open times are left.</strong> Reply to the email this link came in and we will find one with you.</p></div>
        ) : (
          <div className="bk-picker">
            <div className="bk-days" role="radiogroup" aria-label="Day">
              {days.map(([k, first]) => (
                <button key={k} type="button" role="radio" aria-checked={day === k} className={`bk-day${day === k ? " is-on" : ""}`}
                        onClick={() => { setDay(k); setChosen(null); }}>
                  <span className="bk-day-w">{dayShort(first)}</span><span className="bk-day-d">{dayNum(first)}</span>
                </button>
              ))}
            </div>
            <div>
              {day ? <p className="bk-day-title">{dayLabel(dayTimes[0] ?? days[0][1])}</p> : null}
              <div className="bk-times" role="radiogroup" aria-label="Time">
                {dayTimes.map(t => (
                  <button key={t} type="button" role="radio" aria-checked={chosen === t} className={`bk-time${chosen === t ? " is-on" : ""}`}
                          onClick={() => setChosen(t)}>{timeLabel(t)}</button>
                ))}
              </div>
            </div>
          </div>
        )}
        <div className="exec-actions">
          <button type="button" className="exec-btn exec-btn-primary" disabled={!chosen} onClick={() => { setError(null); setStep("confirm"); }}>
            Select this time<Arrow />
          </button>
          {me?.booked_at ? <button type="button" className="exec-btn exec-btn-ghost" onClick={() => setStep("booked")}>Keep my time</button> : null}
          <span className="exec-actions-hint">{chosen ? whenLabel(chosen) : "Pick a day, then a time"}</span>
        </div>
      </div>
    );
  }

  if (step === "confirm" && me && chosen) {
    return (
      <div className="exec-card">
        <p className="micro exec-stage-count">Step 3 of 3</p>
        <h1 ref={headingRef} tabIndex={-1}>Check and book.</h1>
        <p className="exec-sub">Make sure this is you and the time is right.</p>
        <dl className="exec-done-rows">
          <div><dt>Name</dt><dd>{me.name}</dd></div>
          <div><dt>Western email</dt><dd>{me.email}</dd></div>
          <div><dt>Program</dt><dd>{me.program}</dd></div>
          <div><dt>Year</dt><dd>{me.year}</dd></div>
          <div><dt>Interview</dt><dd>{whenLabel(chosen)}</dd></div>
          <div><dt>Length</dt><dd>30 minutes, online</dd></div>
        </dl>
        {errorBox}
        <div className="exec-actions">
          <button type="button" className="exec-btn exec-btn-primary" onClick={book} disabled={busy}>{busy ? "Booking..." : "Book interview"}<Arrow /></button>
          <button type="button" className="exec-btn exec-btn-ghost" onClick={() => setStep("pick")} disabled={busy}>Back</button>
        </div>
      </div>
    );
  }

  if (step !== "done" || !me?.booked_at) {
    return (
      <div className="exec-card">
        <h1 ref={headingRef} tabIndex={-1}>Something went wrong.</h1>
        {errorBox}
        <div className="exec-actions"><button type="button" className="exec-btn exec-btn-primary" onClick={() => { setError(null); setStep("signin"); }}>Start again<Arrow /></button></div>
      </div>
    );
  }
  return (
    <div className="exec-card exec-done" role="status">
      <h1 ref={headingRef} tabIndex={-1}>You&rsquo;re booked.</h1>
      <p>
        Your interview is on <strong>{me?.booked_at ? whenLabel(me.booked_at) : ""}</strong> (Toronto time).
        You will soon get an email with the meeting link from your interviewer. Check your junk folder if it has not arrived by the day before.
      </p>
      <dl className="exec-done-rows">
        <div><dt>Booked as</dt><dd>{me?.name}</dd></div>
        <div><dt>Link goes to</dt><dd>{me?.email}</dd></div>
      </dl>
      <div className="exec-actions">
        {me?.booked_at ? <a className="exec-btn exec-btn-ghost" href={icsHref(me.booked_at)} download="wec-rep-interview.ics">Add to my calendar</a> : null}
        <Link className="exec-btn exec-btn-primary" href="/">Back to the site<Arrow /></Link>
      </div>
      <p className="bk-small">Need a different time? Come back to this page with the same email and last name, up to 3 hours before.</p>
    </div>
  );
}
