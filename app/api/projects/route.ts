import { z } from "zod";
import { createProject, listProjects } from "@/projects/repository";
import { errorResponse } from "@/http/errors";

const createSchema = z.object({
  name: z.string().trim().min(1).max(100),
  templateId: z.string().min(1).default("static-web"),
});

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
    const projectId = await createProject(input.name, input.templateId);
    return Response.json({ projectId }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
