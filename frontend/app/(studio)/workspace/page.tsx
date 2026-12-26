import type { Metadata } from "next";
import { SongWorkspace } from "@/features/workspace/song-workspace";

export const metadata: Metadata = { title: "Workspace · Muse" };

export default async function WorkspacePage({ searchParams }: {
  searchParams: Promise<{ view?: string }>;
}) {
  return <SongWorkspace initialView={(await searchParams).view === "study" ? "study" : "practice"} />;
}
