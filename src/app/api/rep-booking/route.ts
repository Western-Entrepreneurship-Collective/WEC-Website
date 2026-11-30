/**
 * GET  /api/rep-booking: { open } and nothing else.
 * POST /api/rep-booking: { action, email, lastName, startsAt? }
 *   lookup → who they are and their booking, or 404
 *   times  → the open times (ISO strings)
 *   book   → books or moves their interview
 *   cancel → cancels it
 *
 * Every call carries the email and last name again: nothing is remembered between
 * calls, and the database checks them every time (src/lib/repBookingServer.ts).
 *
 * ⛔ No answers or emails are logged. ⛔ Nothing here sends email.
 */
import { clientIp } from "@/lib/repApplicationsServer";
import { BOOKING_WINDOW_MS, BookingError, bookingOverLimit, bookingRpc, repBookingOn } from "@/lib/repBookingServer";

const LOG = "[rep-booking]";
const HONEYPOT = "website";

function send(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

const STATUS: Record<string, number> = { P0404: 404, P0409: 409, P0410: 410, P0422: 422 };

export async function GET() {
  return send({ open: repBookingOn() });
}

export async function POST(request: Request) {
  if (bookingOverLimit(clientIp(request))) {
    return send({ error: "rate_limited" }, 429, { "Retry-After": String(Math.ceil(BOOKING_WINDOW_MS / 1000)) });
  }
  if (!repBookingOn()) return send({ error: "closed" }, 503);

  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > 2000) return send({ error: "bad_request" }, 400);
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object") return send({ error: "bad_request" }, 400);
    body = parsed as Record<string, unknown>;
  } catch {
    return send({ error: "bad_request" }, 400);
  }
  if (String(body[HONEYPOT] ?? "").trim()) return send({ error: "not_found" }, 404);

  const email = String(body.email ?? "").trim().toLowerCase().slice(0, 200);
  const lastName = String(body.lastName ?? "").trim().slice(0, 100);
  if (!email || !lastName) return send({ error: "bad_request" }, 400);
  const who = { p_email: email, p_last: lastName };

  try {
    switch (body.action) {
      case "lookup": {
        const me = await bookingRpc<unknown>("service_rep_booking_lookup", who);
        return me ? send({ ok: true, me }) : send({ error: "not_found" }, 404);
      }
      case "times": {
        const times = await bookingRpc<string[] | null>("service_rep_booking_times", who);
        return times ? send({ ok: true, times }) : send({ error: "not_found" }, 404);
      }
      case "book": {
        const at = new Date(String(body.startsAt ?? ""));
        if (Number.isNaN(at.getTime())) return send({ error: "bad_request" }, 400);
        const result = await bookingRpc<unknown>("service_rep_book", { ...who, p_starts_at: at.toISOString() });
        return send({ ok: true, result });
      }
      case "cancel": {
        await bookingRpc("service_rep_cancel", who);
        return send({ ok: true });
      }
      default:
        return send({ error: "bad_request" }, 400);
    }
  } catch (error) {
    if (error instanceof BookingError && STATUS[error.code]) {
      return send({ error: "refused", message: error.message }, STATUS[error.code]);
    }
    console.error(`${LOG} ${String(body.action)} failed:`, (error as Error).message);
    return send({ error: "unreachable" }, 502);
  }
}
