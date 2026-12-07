import "server-only";
import { createServiceClient, serviceRpc } from "@/lib/os/admin";
import { RESUME_MAX_BYTES, type ContentApplication } from "@/lib/contentApplications";

/**
 * Content team applications in Supabase
 * (supabase/migrations/20261207000100_content_applications.sql).
 *
 * WEC_CONTENT_APPLICATIONS=on opens the form. Unset or anything else, it is closed
 * and nothing is saved. Server-only, so turning it off is a change in Vercel and a
 * redeploy, the same as WEC_REP_APPLICATIONS.
 */
export function contentApplicationsOn() {
  return process.env.WEC_CONTENT_APPLICATIONS === "on";
}

/**
 * The form is open when the Vercel switch is on AND the VP Content has not closed
 * it in WEC OS (/os/content-hiring, os.settings content_applications_open).
 *
 * If the database cannot answer: pages (/apply, /links) go by the Vercel switch
 * alone, so a blip never hides the card; the form itself (failClosed) refuses,
 * since it could not save anyway. A database without the review migration yet
 * counts as open.
 */
export async function contentApplicationsOpen({ failClosed = false } = {}) {
  if (!contentApplicationsOn()) return false;
  try {
    return (await serviceRpc<boolean>("service_content_open")) !== false;
  } catch (error) {
    if (/could not find the function/i.test((error as Error)?.message ?? "")) return true;
    console.error("[content-applications] open check failed");
    return !failClosed;
  }
}

/** Deletes resumes from storage after the round is closed. Returns how many failed. */
export async function removeContentResumes(paths: string[]) {
  if (!paths.length) return 0;
  let failed = 0;
  const storage = createServiceClient().storage.from(BUCKET);
  // The storage API takes up to 1000 paths per call.
  for (let i = 0; i < paths.length; i += 1000) {
    const { error } = await storage.remove(paths.slice(i, i + 1000));
    if (error) failed += Math.min(1000, paths.length - i);
  }
  return failed;
}

/** A one-minute link to a resume: shown in the browser, or saved when a file name is given. */
export async function signedResumeUrl(path: string, downloadAs?: string) {
  const { data, error } = await createServiceClient().storage.from(BUCKET).createSignedUrl(path, 60, downloadAs ? { download: downloadAs } : undefined);
  if (error || !data) return null;
  return data.signedUrl;
}

const BUCKET = "hiring-resumes";
const FOLDER = "content-team-2026-27";

/**
 * Checks the file is really a PDF: its first bytes must be "%PDF-". A renamed
 * image or document is refused whatever its name or type says.
 */
export function isPdf(bytes: Uint8Array) {
  return bytes.length > 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
}

/**
 * Uploads the resume, then saves the application with its path. If the save does
 * not add a row (this email already applied) or fails, the file just uploaded is
 * removed, so no resume is ever stored without its application.
 * "new" when saved, "existing" when this email already applied this round.
 */
export async function saveContentApplication(a: ContentApplication, resume: Uint8Array): Promise<"new" | "existing"> {
  if (resume.byteLength > RESUME_MAX_BYTES || !isPdf(resume)) throw new Error("resume rejected");
  const storage = createServiceClient().storage.from(BUCKET);
  const path = `${FOLDER}/${crypto.randomUUID()}.pdf`;
  const { error: uploadError } = await storage.upload(path, resume, { contentType: "application/pdf", upsert: false });
  if (uploadError) throw new Error(`upload failed: ${uploadError.message}`);

  let added: boolean;
  try {
    added = await serviceRpc<boolean>("service_apply_content", {
      p_name: a.name,
      p_western_email: a.westernEmail,
      p_program: a.program,
      p_year: a.year,
      p_about: a.about,
      p_experience: a.experience,
      p_tools: a.tools,
      p_low_signups: a.lowSignups,
      p_other_clubs: a.otherClubs,
      p_resume_path: path,
    });
  } catch (error) {
    await storage.remove([path]).catch(() => undefined);
    throw error;
  }
  if (!added) await storage.remove([path]).catch(() => undefined);
  return added ? "new" : "existing";
}

// ─── Rate limit ──────────────────────────────────────────────────────────────
// 5 submissions per IP per 10 minutes, in memory, its own counter (same rule as
// the rep form: it slows a script down rather than stopping a determined one).
const RATE_LIMIT = 5;
export const RATE_WINDOW_MS = 10 * 60 * 1000;
const hits = new Map<string, number[]>();

export function overLimit(ip: string) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter(t => now - t < RATE_WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > RATE_LIMIT;
}
