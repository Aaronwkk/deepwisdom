import { Suspense } from "react";
import { ProjectStudio } from "@/components/studio";

export default function ProjectPage() {
  return (
    <Suspense fallback={<main className="main">正在打开项目…</main>}>
      <ProjectStudio />
    </Suspense>
  );
}
