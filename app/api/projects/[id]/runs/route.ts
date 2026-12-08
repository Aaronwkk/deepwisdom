import { z } from "zod";
import { errorResponse } from "@/http/errors";
import { runRequestSchema } from "@/runs/contracts";
import { createRun, listRuns } from "@/runs/repository";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    return Response.json(await listRuns(z.uuid().parse(id)));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const input = runRequestSchema.parse(await request.json());
    const runId = await createRun(z.uuid().parse(id), input);
    return Response.json({ runId }, { status: 202 });
  } catch (error) {
    return errorResponse(error);
  }
}
