import "server-only";
import { createServiceClient } from "@/lib/os/admin";

/**
 * First Year Rep interview booking, the server side of
 * /apply/first-year-rep/interview (supabase/migrations/20261130000200_rep_booking.sql).
 *
 * WEC_REP_BOOKING=on opens the page. Unset or anything else, the page says booking
 * is closed and the route refuses before calling the database. Server-only, so
 * turning it off is a change in Vercel and a redeploy, like WEC_REP_APPLICATIONS.
 *
 * Every check (shortlist, last name, the 3-hour rule, the close date, one booking
 * per person, one person per slot) is in the database. ⛔ Nothing here sends email.
 */
export function repBookingOn() {
  return process.env.WEC_REP_BOOKING === "on";
}

export class BookingError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

/** A database call that keeps the error code, so the page can say the right thing. */
export async function bookingRpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const client = createServiceClient() as unknown as {
    schema(s: string): { rpc(fn: string, a: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }> };
  };
  const { data, error } = await client.schema("api").rpc(name, args);
  if (error) throw new BookingError(error.code ?? "", error.message);
  return data as T;
}

// ─── Rate limit ──────────────────────────────────────────────────────────────
// 40 requests per IP per 10 minutes, in memory, its own counter. Booking takes a
// few calls (sign in, list times, book), so this is looser than the application
// form's; it still slows down anyone guessing emails and last names.
const RATE_LIMIT = 40;
export const BOOKING_WINDOW_MS = 10 * 60 * 1000;
const hits = new Map<string, number[]>();

export function bookingOverLimit(ip: string) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter(t => now - t < BOOKING_WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > RATE_LIMIT;
}
