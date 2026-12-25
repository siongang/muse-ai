import type { Metadata } from "next";
import { SongWorkspace } from "@/features/workspace/song-workspace";

export const metadata: Metadata = { title: "Workspace · Muse" };

export default async function WorkspacePage({ searchParams }: {
  searchParams: Promise<{ view?: string; import?: string }>;
}) {
  const params = await searchParams;
  return <SongWorkspace initialImport={params.import === "1"} initialView={params.view === "study" ? "study" : "practice"} />;
}
