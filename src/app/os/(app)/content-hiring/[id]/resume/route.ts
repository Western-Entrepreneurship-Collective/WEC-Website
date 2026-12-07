import { notFound } from "next/navigation";
import { signedResumeUrl } from "@/lib/contentApplicationsServer";
import { rpc } from "@/lib/os/supabase";

// The check runs as the signed-in person (api.content_resume_path refuses anyone
// without content_hiring.review, and records the opening); only then does the
// service key sign a link to the PDF, good for one minute. ?download saves it
// instead of showing it.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const path = await rpc<string>("content_resume_path", { p_id: id }).catch(() => null);
  if (!path) notFound();
  const download = new URL(request.url).searchParams.has("download");
  const url = await signedResumeUrl(path, download ? "resume.pdf" : undefined);
  if (!url) notFound();
  return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": "no-store" } });
}
