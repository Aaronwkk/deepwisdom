import {
  catalogKindSchema,
  catalogList,
  saveCatalogDraft,
} from "@/catalog/admin";
import { requireAdmin, requireSameOrigin } from "@/auth/session";
import { errorResponse } from "@/http/errors";

export async function GET(
  request: Request,
  context: { params: Promise<{ kind: string }> },
) {
  try {
    requireAdmin(request);
    const { kind } = await context.params;
    return Response.json(await catalogList(catalogKindSchema.parse(kind)));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ kind: string }> },
) {
  try {
    requireAdmin(request);
    requireSameOrigin(request);
    const { kind } = await context.params;
    await saveCatalogDraft(catalogKindSchema.parse(kind), await request.json());
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
