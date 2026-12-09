import { z } from "zod";
import { AgentError } from "./model";
import type { ModelConfiguration } from "../core/contracts";

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}
export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  reasoning_content?: string;
}

const messageSchema = z.object({
  content: z.string().nullable().optional(),
  reasoning_content: z.string().optional(),
  tool_calls: z
    .array(
      z.object({
        id: z.string(),
        type: z.literal("function"),
        function: z.object({ name: z.string(), arguments: z.string() }),
      }),
    )
    .optional(),
});

export async function requestToolTurn(
  messages: ChatMessage[],
  tools: unknown[],
  signal: AbortSignal,
  configuration: ModelConfiguration = {},
  onModelCall?: () => void,
) {
  const MODEL_API_KEY = configuration.apiKey ?? process.env[configuration.apiKeyEnv ?? "MODEL_API_KEY"];
  const MODEL_NAME = configuration.name ?? process.env.MODEL_NAME;
  const MODEL_BASE_URL = configuration.baseUrl ?? process.env.MODEL_BASE_URL;
  if (!MODEL_API_KEY || !MODEL_NAME || !MODEL_BASE_URL)
    throw new AgentError("MODEL_NOT_CONFIGURED", "请配置模型服务。");
  onModelCall?.();
  const response = await fetch(
    `${MODEL_BASE_URL.replace(/\/$/, "")}/chat/completions`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${MODEL_API_KEY}`,
      },
      body: JSON.stringify({
        model: MODEL_NAME,
        messages,
        tools,
        tool_choice: "auto",
      }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
    },
  );
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    const detail =
      typeof error?.error?.message === "string"
        ? error.error.message.replaceAll(MODEL_API_KEY, "[redacted]").slice(0, 500)
        : "";
    throw new AgentError(
      "MODEL_REQUEST_FAILED",
      `模型工具调用请求失败（HTTP ${response.status}）。${detail}`,
    );
  }
  const result = z
    .object({ choices: z.array(z.object({ message: messageSchema })).min(1) })
    .parse(await response.json());
  return result.choices[0].message;
}
