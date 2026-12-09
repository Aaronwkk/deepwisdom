import { z } from "zod";
import { errorResponse } from "@/http/errors";
import { listProjectVersions } from "@/projects/repository";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    return Response.json(await listProjectVersions(z.uuid().parse(id)));
  } catch (error) {
    return errorResponse(error);
  }
}
