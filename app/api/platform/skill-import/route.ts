import { z } from "zod";
import { requireSameOrigin } from "@/auth/session";
import { errorResponse } from "@/http/errors";
import { previewGithubSkill } from "@/skills/github-import";

const importSchema = z.object({ url: z.string().trim().min(1).max(2000) });

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const { url } = importSchema.parse(await request.json());
    return Response.json(await previewGithubSkill(url));
  } catch (error) {
    return errorResponse(error);
  }
}
