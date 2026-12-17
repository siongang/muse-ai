import type { Metadata } from "next";
import { StudyLibrary } from "@/features/study/study-library-view";

export const metadata: Metadata = { title: "Your songs · Piano Study" };

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ layout?: string }>;
}) {
  const aside = process.env.MUSICAI_LIBRARY_REVIEW === "1"
    && (await searchParams).layout === "aside";
  return <StudyLibrary aside={aside} />;
}
