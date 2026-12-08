import { Studio } from "@/components/studio";

export default async function ProjectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <Studio projectId={id} />;
}
