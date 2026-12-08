import { createHmac, scryptSync, timingSafeEqual } from "node:crypto";
import { HttpError } from "../http/errors";

export const sessionCookie = "atoms_session";

function secret(): string {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32)
    throw new HttpError(503, "请先配置 AUTH_SECRET。");
  return value;
}

export function createSession(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ userId, expires: Date.now() + 12 * 60 * 60 * 1000 }),
  ).toString("base64url");
  const signature = createHmac("sha256", secret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

export function sessionUser(cookie: string | null): string | null {
  const value = cookie
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${sessionCookie}=`))
    ?.slice(sessionCookie.length + 1);
  if (!value) return null;
  const [payload, provided] = value.split(".");
  if (!payload || !provided) return null;
  const expected = createHmac("sha256", secret())
    .update(payload)
    .digest("base64url");
  if (
    provided.length !== expected.length ||
    !timingSafeEqual(Buffer.from(provided), Buffer.from(expected))
  )
    return null;
  try {
    const decoded = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    );
    return typeof decoded.userId === "string" &&
      Number.isFinite(decoded.expires) &&
      decoded.expires > Date.now()
      ? decoded.userId
      : null;
  } catch {
    return null;
  }
}

export function isSuperAdmin(userId: string | null): boolean {
  return (
    !!userId &&
    !!process.env.SUPER_ADMIN_USER_ID &&
    userId === process.env.SUPER_ADMIN_USER_ID
  );
}

export function requireAdmin(request: Request): string {
  const userId = sessionUser(request.headers.get("cookie"));
  if (!userId) throw new HttpError(401, "请先登录。");
  if (!isSuperAdmin(userId)) throw new HttpError(403, "需要超级管理员权限。");
  return userId;
}

export function verifyAdminPassword(userId: string, password: string): boolean {
  const expectedPassword = process.env.SUPER_ADMIN_PASSWORD;
  if (!expectedPassword) throw new HttpError(503, "请先配置管理员登录信息。");
  const matches = timingSafeEqual(
    scryptSync(password, secret(), 32),
    scryptSync(expectedPassword, secret(), 32),
  );
  return matches && isSuperAdmin(userId);
}

export function requireSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  const expected = new URL(request.url);
  expected.host = request.headers.get("host") ?? expected.host;
  if (origin && origin !== expected.origin)
    throw new HttpError(403, "请求来源不允许。");
}
