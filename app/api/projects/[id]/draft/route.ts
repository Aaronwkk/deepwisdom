import { z } from "zod";
import { errorResponse } from "@/http/errors";
import { discardDraft, saveDraft, saveDraftSchema } from "@/projects/drafts";

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const revision = await saveDraft(
      z.uuid().parse(id),
      saveDraftSchema.parse(await request.json()),
    );
    return Response.json({ revision });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const { revision } = z
      .object({ revision: z.number().int().positive() })
      .parse(await request.json());
    await discardDraft(z.uuid().parse(id), revision);
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
