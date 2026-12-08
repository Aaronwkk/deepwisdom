import { z } from "zod";
import { createProject, listProjects } from "@/projects/repository";
import { errorResponse } from "@/http/errors";
import { getProject } from "@/projects/repository";
import { createRun } from "@/runs/repository";
import { randomUUID } from "node:crypto";

const createSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    request: z.string().trim().min(1).max(12000).optional(),
    templateId: z.string().min(1).default("react-vite"),
  })
  .refine((value) => value.name || value.request);

export async function GET() {
  try {
    return Response.json(await listProjects());
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const input = createSchema.parse(await request.json());
    const projectId = await createProject(
      input.name ?? input.request!.slice(0, 40),
      input.templateId,
    );
    if (input.request) {
      const project = await getProject(projectId);
      await createRun(projectId, {
        kind: "generate",
        requestId: randomUUID(),
        baseVersionId: project.headVersionId,
        request: input.request,
      });
    }
    return Response.json({ projectId }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
