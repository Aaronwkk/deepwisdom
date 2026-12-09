import { catalogList, saveCatalogDraft } from "@/catalog/admin";
import { requireSameOrigin } from "@/auth/session";
import { errorResponse } from "@/http/errors";

export async function GET() {
  try {
    return Response.json(await catalogList("skills"));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    await saveCatalogDraft("skills", await request.json());
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
