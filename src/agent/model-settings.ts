import { z } from "zod";
import type { ModelConfiguration } from "../core/contracts";
import { readLocal, writeLocal } from "../storage/local";

const key = "model";
const tokenKey = "atoms-studio:model-token";
const baseUrl = "https://api.deepseek.com";
const defaultModel = "deepseek-flash";

const modelSchema = z.string().trim().max(80).regex(/^deepseek-[a-z0-9-]+$/);
const tokenSchema = z.string().trim().min(1).max(512).regex(/^[!-~]+$/);

export function deepseekSettings() {
  return {
    model: readLocal<string>(key) ?? defaultModel,
    hasToken: Boolean(sessionStorage.getItem(tokenKey)),
  };
}

export function saveDeepseekSettings(model: string, token: string) {
  const name = modelSchema.parse(model);
  const apiKey = token.trim() ? tokenSchema.parse(token) : undefined;
  writeLocal(key, name);
  if (apiKey) sessionStorage.setItem(tokenKey, apiKey);
}

export function clearModelToken() {
  sessionStorage.removeItem(tokenKey);
}

export function configuredModel(): ModelConfiguration | undefined {
  const apiKey = sessionStorage.getItem(tokenKey);
  if (apiKey) return { name: deepseekSettings().model, baseUrl, apiKey };
}
