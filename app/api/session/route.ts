import { z } from "zod";
import {
  createSession,
  isSuperAdmin,
  requireSameOrigin,
  sessionCookie,
  sessionUser,
  verifyAdminPassword,
} from "@/auth/session";
import { errorResponse, HttpError } from "@/http/errors";

export async function GET(request: Request) {
  try {
    const userId = sessionUser(request.headers.get("cookie"));
    return Response.json({ userId, isAdmin: isSuperAdmin(userId) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const input = z
      .object({
        userId: z.string().min(1).max(100),
        password: z.string().min(1).max(200),
      })
      .parse(await request.json());
    if (!verifyAdminPassword(input.userId, input.password))
      throw new HttpError(401, "账号或密码不正确。");
    const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
    return Response.json(
      { userId: input.userId, isAdmin: true },
      {
        headers: {
          "Set-Cookie": `${sessionCookie}=${createSession(input.userId)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=43200${secure}`,
        },
      },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    requireSameOrigin(request);
    return Response.json(
      { ok: true },
      {
        headers: {
          "Set-Cookie": `${sessionCookie}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`,
        },
      },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
