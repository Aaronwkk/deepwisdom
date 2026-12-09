import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { z } from "zod";
import type { ModelConfiguration } from "../core/contracts";
import { database } from "../db/client";
import { HttpError } from "../http/errors";

const baseUrl = "https://api.deepseek.com";
const defaultModel = "deepseek-flash";

export const deepseekSettingsSchema = z.object({
  model: z.string().trim().max(80).regex(/^deepseek-[a-z0-9-]+$/),
  token: z.string().trim().min(1).max(512).regex(/^[!-~]+$/).optional(),
});

type SettingsRow = { model_name: string; encrypted_token: string | null };

function encryptionKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new HttpError(503, "请先配置 AUTH_SECRET。");
  return scryptSync(secret, "atoms:deepseek-token", 32);
}

function encrypt(token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString("base64url")).join(".");
}

function decrypt(value: string) {
  const [iv, tag, data] = value.split(".").map((part) => Buffer.from(part, "base64url"));
  const cipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(data), cipher.final()]).toString("utf8");
}

async function loadSettings(query: Pick<ReturnType<typeof database>, "query">) {
  const { rows } = await query.query<SettingsRow>(
    "SELECT model_name, encrypted_token FROM model_settings WHERE provider = 'deepseek'",
  );
  return rows[0];
}

function environmentToken() {
  const configuredUrl = process.env.MODEL_BASE_URL?.replace(/\/+$/, "");
  if (configuredUrl && configuredUrl !== baseUrl && configuredUrl !== baseUrl + "/v1") return undefined;
  return process.env.MODEL_API_KEY;
}

export async function deepseekSettings() {
  const saved = await loadSettings(database());
  const envModel = process.env.MODEL_NAME;
  return {
    model: saved?.model_name ?? (envModel?.startsWith("deepseek-") ? envModel : defaultModel),
    hasToken: Boolean(saved?.encrypted_token || environmentToken()),
  };
}

export async function saveDeepseekSettings(settings: z.infer<typeof deepseekSettingsSchema>) {
  await database().query(
    `INSERT INTO model_settings (provider, model_name, encrypted_token) VALUES ('deepseek', $1, $2)
     ON CONFLICT (provider) DO UPDATE SET model_name = EXCLUDED.model_name,
       encrypted_token = coalesce(EXCLUDED.encrypted_token, model_settings.encrypted_token)`,
    [settings.model, settings.token ? encrypt(settings.token) : null],
  );
}

export async function configuredModel(
  query: Pick<ReturnType<typeof database>, "query">,
): Promise<ModelConfiguration | undefined> {
  const saved = await loadSettings(query);
  if (!saved) return;
  return {
    name: saved.model_name,
    baseUrl,
    apiKey: saved.encrypted_token ? decrypt(saved.encrypted_token) : environmentToken() ?? "",
  };
}
