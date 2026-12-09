import { z } from "zod";
import { errorResponse } from "@/http/errors";
import { getProjectVersion } from "@/projects/repository";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; versionId: string }> },
) {
  try {
    const { id, versionId } = await context.params;
    return Response.json(await getProjectVersion(z.uuid().parse(id), z.uuid().parse(versionId)));
  } catch (error) {
    return errorResponse(error);
  }
}
