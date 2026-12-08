import { listTemplates } from "@/catalog/repository";
import { errorResponse } from "@/http/errors";

export async function GET() {
  try {
    const templates = await listTemplates();
    return Response.json(
      templates.map(({ id, version, name, description, stackId }) => ({
        id,
        version,
        name,
        description,
        stackId,
      })),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
