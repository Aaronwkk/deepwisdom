import { requireSameOrigin } from "@/auth/session";
import { deepseekSettings, deepseekSettingsSchema, saveDeepseekSettings } from "@/agent/model-settings";
import { errorResponse } from "@/http/errors";

export async function GET() {
  try {
    return Response.json(await deepseekSettings(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(request: Request) {
  try {
    requireSameOrigin(request);
    const settings = deepseekSettingsSchema.parse(await request.json());
    await saveDeepseekSettings(settings);
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
