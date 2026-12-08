import { createHmac, timingSafeEqual } from "node:crypto";

function signature(id: string, expires: string): string {
  const secret = process.env.PREVIEW_SECRET;
  if (!secret || secret.length < 32)
    throw new Error("PREVIEW_SECRET 至少需要 32 个字符。");
  return createHmac("sha256", secret).update(`${id}:${expires}`).digest("hex");
}

export function previewUrl(id: string): string {
  const origin = new URL(process.env.PREVIEW_ORIGIN ?? "http://127.0.0.1:4100");
  const expires = String(Math.floor(Date.now() / 1000) + 3600);
  return new URL(
    `/a/${id}/${expires}/${signature(id, expires)}/index.html`,
    origin,
  ).href;
}

export function validPreviewSignature(
  id: string,
  expires: string,
  supplied: string,
): boolean {
  if (!/^\d+$/.test(expires) || Number(expires) < Date.now() / 1000)
    return false;
  if (!/^[a-f0-9]{64}$/.test(supplied)) return false;
  return timingSafeEqual(
    Buffer.from(supplied, "hex"),
    Buffer.from(signature(id, expires), "hex"),
  );
}
