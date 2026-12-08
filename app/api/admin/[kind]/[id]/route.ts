import { catalogAction, catalogKindSchema } from "@/catalog/admin";
import { requireAdmin, requireSameOrigin } from "@/auth/session";
import { errorResponse } from "@/http/errors";
import { HttpError } from "@/http/errors";
import { database } from "@/db/client";
import { z } from "zod";

export async function GET(
  request: Request,
  context: { params: Promise<{ kind: string; id: string }> },
) {
  try {
    requireAdmin(request);
    const { kind: value, id } = await context.params;
    const kind = catalogKindSchema.parse(value);
    const version = z.coerce
      .number()
      .int()
      .positive()
      .parse(new URL(request.url).searchParams.get("version"));
    const result = await database().query(
      "SELECT definition FROM catalog_versions WHERE kind = $1 AND item_id = $2 AND version = $3",
      [kind === "skills" ? "skill" : "template", id, version],
    );
    if (!result.rowCount) throw new HttpError(404, "版本不存在。");
    return Response.json(result.rows[0].definition);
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
