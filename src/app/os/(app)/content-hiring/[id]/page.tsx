import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ContentApplicantView } from "@/components/os/ContentHiringViews";
import { requireMe } from "@/lib/os/dal";
import { RpcError, rpc } from "@/lib/os/supabase";
import { CONTENT_HIRING_PATH, type ContentReview } from "@/lib/contentReview";

export const metadata: Metadata = { title: "Content applicant" };

export default async function ContentApplicantPage({ params }: { params: Promise<{ id: string }> }) {
  await requireMe();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  let r: ContentReview;
  try {
    r = await rpc<ContentReview>("content_get", { p_id: id });
  } catch (error) {
    if (error instanceof RpcError && error.code === "P0404") notFound();
    throw error;
  }
  return <ContentApplicantView r={r} resumeSrc={`${CONTENT_HIRING_PATH}/${id}/resume`} />;
}
