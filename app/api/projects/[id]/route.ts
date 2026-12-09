import { z } from "zod";
import { deleteProject, getProject } from "@/projects/repository";
import { requireSameOrigin } from "@/auth/session";
import { errorResponse } from "@/http/errors";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    return Response.json(await getProject(z.uuid().parse(id)));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    requireSameOrigin(request);
    const { id } = await context.params;
    await deleteProject(z.uuid().parse(id));
    return new Response(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}
