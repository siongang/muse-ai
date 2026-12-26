import type { Metadata } from "next";
import { ProjectHome } from "@/features/projects/project-home";

export const metadata: Metadata = { title: "Projects · Muse" };

export default function ProjectsPage() {
  return <ProjectHome/>;
}
