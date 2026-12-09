import { catalogAction, catalogKindSchema, catalogVersion } from "@/catalog/admin";
import { requireAdmin, requireSameOrigin } from "@/auth/session";
import { errorResponse } from "@/http/errors";

export async function GET(
  request: Request,
  context: { params: Promise<{ kind: string; id: string }> },
) {
  try {
    requireAdmin(request);
    const { kind: value, id } = await context.params;
    const kind = catalogKindSchema.parse(value);
    return Response.json(
      await catalogVersion(kind, id, new URL(request.url).searchParams.get("version")),
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ kind: string; id: string }> },
) {
  try {
    requireAdmin(request);
    requireSameOrigin(request);
    const { kind, id } = await context.params;
    await catalogAction(
      catalogKindSchema.parse(kind),
      id,
      await request.json(),
    );
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
