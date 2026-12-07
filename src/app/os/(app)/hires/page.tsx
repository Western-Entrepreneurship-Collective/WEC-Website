import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HiresView } from "@/components/os/Hires";
import { requireMe } from "@/lib/os/dal";
import { RpcError, rpc } from "@/lib/os/supabase";
import { addHire, removeHire, setHireStep, updateHire } from "@/lib/os/actions/hires";
import type { HiresList } from "@/lib/hires";

export const metadata: Metadata = { title: "New hires" };

// Everyone hired, for the VP Operations seat to onboard.
export default async function HiresPage() {
  await requireMe();
  // The database decides who may see this. Anyone without hires.manage gets a
  // 404, the same as a page that does not exist.
  let list: HiresList;
  try {
    list = await rpc<HiresList>("hires_list");
  } catch (error) {
    if (error instanceof RpcError && error.code === "P0404") notFound();
    throw error;
  }
  return <HiresView list={list} actions={{ add: addHire, update: updateHire, step: setHireStep, remove: removeHire }} />;
}
