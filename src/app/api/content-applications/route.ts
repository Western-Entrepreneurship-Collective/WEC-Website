/**
 * GET  /api/content-applications: answers { connected, ready } and nothing else.
 * POST /api/content-applications: takes a Content team application as multipart
 *      form data: "application" (the answers as JSON) and "resume" (a PDF), and
 *      saves both (src/lib/contentApplicationsServer.ts).
 *
 * Open only while WEC_CONTENT_APPLICATIONS=on and the VP Content has not closed
 * the form in WEC OS. Closed, GET says so and POST refuses with not_connected
 * before reading anything.
 *
 * The upload is hardened in this order: the body's size first (before reading
 * it), then the answers and consent, then the file's name, type and size, then its
 * real first bytes. ⛔ No answers and no file contents are logged.
 */
import { HONEYPOT, RESUME_FIELD, RESUME_MAX_BYTES, checkContentApplication, cleanContentSubmission, resumeProblem } from "@/lib/contentApplications";
import { RATE_WINDOW_MS, contentApplicationsOpen, isPdf, overLimit, saveContentApplication } from "@/lib/contentApplicationsServer";
import { clientIp } from "@/lib/repApplicationsServer";
import { hasConsent } from "@/lib/privacy";

const LOG = "[content-applications]";
// The file plus about 60 KB of answers and form overhead.
const MAX_BODY_BYTES = RESUME_MAX_BYTES + 100_000;

function send(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export async function GET() {
  const on = await contentApplicationsOpen();
  return send({ connected: on, ready: on });
}

export async function POST(request: Request) {
  if (overLimit(clientIp(request))) {
    return send({ error: "rate_limited" }, 429, { "Retry-After": String(Math.ceil(RATE_WINDOW_MS / 1000)) });
  }
  if (!(await contentApplicationsOpen({ failClosed: true }))) return send({ error: "not_connected" }, 503);

  // Refuse an oversized body before reading it. No length at all is refused too.
  const length = Number(request.headers.get("content-length") ?? "");
  if (!Number.isFinite(length) || length <= 0) return send({ error: "bad_request" }, 411);
  if (length > MAX_BODY_BYTES) return send({ error: "too_large" }, 413);
  if (!(request.headers.get("content-type") ?? "").startsWith("multipart/form-data")) return send({ error: "bad_request" }, 400);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return send({ error: "bad_request" }, 400);
  }

  let body: unknown;
  try {
    const raw = form.get("application");
    if (typeof raw !== "string" || raw.length > 60_000) return send({ error: "bad_request" }, 400);
    body = JSON.parse(raw);
  } catch {
    return send({ error: "bad_request" }, 400);
  }
  if (!hasConsent(body)) return send({ error: "consent_required" }, 400);
  // A filled honeypot is a bot. Pretend it worked, store nothing.
  if (body && typeof body === "object" && String((body as Record<string, unknown>)[HONEYPOT] ?? "").trim()) {
    return send({ ok: true });
  }
  const application = cleanContentSubmission(body);
  if (!application) return send({ error: "bad_request" }, 400);
  const errors: Record<string, string> = { ...checkContentApplication(application) } as Record<string, string>;

  const file = form.get(RESUME_FIELD);
  const fileProblem = file instanceof File ? resumeProblem({ name: file.name, type: file.type, size: file.size }) : resumeProblem(null);
  let bytes: Uint8Array | null = null;
  if (fileProblem) {
    errors.resume = fileProblem;
  } else if (file instanceof File) {
    bytes = new Uint8Array(await file.arrayBuffer());
    if (!isPdf(bytes)) errors.resume = "That file is not a real PDF. Save your resume as a PDF and attach it again.";
  }
  if (Object.keys(errors).length || !bytes) return send({ error: "invalid", errors }, 400);

  try {
    await saveContentApplication(application, bytes);
    return send({ ok: true });
  } catch (error) {
    console.error(`${LOG} save failed:`, (error as Error).message);
    return send({ error: "unreachable" }, 502);
  }
}
