import { redirect } from "next/navigation";

export default async function LegacyPianoResult({
  params,
}: {
  params: Promise<{ projectId: string; jobId: string }>;
}) {
  const { projectId, jobId } = await params;
  redirect(`/study?${new URLSearchParams({ projectId, jobId })}`);
}
