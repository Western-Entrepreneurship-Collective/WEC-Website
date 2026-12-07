import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { HireDetailView } from "@/components/os/Hires";
import { requireMe } from "@/lib/os/dal";
import { RpcError, rpc } from "@/lib/os/supabase";
import { addHire, removeHire, setHireStep, updateHire } from "@/lib/os/actions/hires";
import { HIRES_PATH, type HireFull } from "@/lib/hires";

export const metadata: Metadata = { title: "New hire" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// One hire: tick the onboarding steps, fix details, keep a note.
export default async function HirePage({ params }: { params: Promise<{ id: string }> }) {
  await requireMe();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  let h: HireFull;
  try {
    h = await rpc<HireFull>("hire_get", { p_id: id });
  } catch (error) {
    // Removed (or never there): back to the list. No permission: a 404 like any
    // page that does not exist.
    if (error instanceof RpcError && error.code === "P0404") {
      if (await rpc<unknown>("hires_list").then(() => true, () => false)) redirect(HIRES_PATH);
      notFound();
    }
    throw error;
  }
  return <HireDetailView h={h} actions={{ add: addHire, update: updateHire, step: setHireStep, remove: removeHire }} />;
}
