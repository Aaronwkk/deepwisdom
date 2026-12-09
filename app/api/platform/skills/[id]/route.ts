import { catalogAction, catalogVersion } from "@/catalog/admin";
import { requireSameOrigin } from "@/auth/session";
import { errorResponse } from "@/http/errors";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const { id } = await context.params;
    return Response.json(await catalogVersion("skills", id, new URL(request.url).searchParams.get("version")));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request, context: Context) {
  try {
    requireSameOrigin(request);
    const { id } = await context.params;
    await catalogAction("skills", id, await request.json());
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
