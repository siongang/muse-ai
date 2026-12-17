import type { Metadata } from "next";
import { StudyWorkspace } from "@/features/study/study-workspace";

export const metadata: Metadata = {
  title: "Song Study · Muse",
  description: "Explore a song at the piano with linked chords and a MIDI note roll.",
};

export default async function StudyPage({
  searchParams,
}: {
  searchParams: Promise<{ keys?: string; view?: string; import?: string }>;
}) {
  const { keys, view, import: importFlag } = await searchParams;
  return <StudyWorkspace initialImport={importFlag === "1"} initialVariant={view === "roll" ? "roll" : "stage"} initialFullKeyboard={keys === "full" ? true : keys === "focus" ? false : null} />;
}
