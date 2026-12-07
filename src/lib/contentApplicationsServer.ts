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
