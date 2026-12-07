import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ContentHiringView } from "@/components/os/ContentHiringViews";
import { requireMe } from "@/lib/os/dal";
import { RpcError, rpc } from "@/lib/os/supabase";
import type { ContentList } from "@/lib/contentReview";

export const metadata: Metadata = { title: "Content hiring" };

// Content team hiring for the VP Content seat. Interviews are booked in her own
// Calendly; this page is where she reads, rates and tracks each applicant.
export default async function ContentHiringPage() {
  await requireMe();
  // The database decides who may see this. Anyone without content_hiring.review
  // gets a 404, the same as a page that does not exist.
  let list: ContentList;
  try {
    list = await rpc<ContentList>("content_list");
  } catch (error) {
    if (error instanceof RpcError && error.code === "P0404") notFound();
    throw error;
  }
  return <ContentHiringView list={list} />;
}
