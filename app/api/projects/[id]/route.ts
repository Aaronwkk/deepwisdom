import { z } from "zod";
import { getProject } from "@/projects/repository";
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
