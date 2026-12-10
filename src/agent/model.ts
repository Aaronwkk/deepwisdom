import { z } from "zod";
import type { RoleInput, RoleOutput } from "../core/contracts";

const reviewSchema = z
  .object({
    approved: z.boolean(),
    diagnostics: z
      .array(
        z.object({
          message: z.string().min(1).max(2000),
          path: z.string().optional(),
          line: z.number().int().positive().optional(),
        }),
      )
      .max(2),
  })
  .refine((value) => value.approved || value.diagnostics.length > 0);

export class AgentError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function reviewCandidate(input: RoleInput): Promise<RoleOutput> {
  const MODEL_API_KEY = input.model?.apiKey;
  const MODEL_NAME = input.model?.name;
  const MODEL_BASE_URL = input.model?.baseUrl;
  if (!MODEL_API_KEY || !MODEL_NAME || !MODEL_BASE_URL) {
    throw new AgentError("MODEL_NOT_CONFIGURED", "请配置模型服务。");
  }
  const changedPaths = input.changes && new Set(input.changes.map(({ path }) => path));
  input.onModelCall?.();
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
        max_tokens: 768,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: `Give a brief advisory review of the changed source. Focus on concrete issues that would break a core user flow or miss an explicit requirement. Ignore cosmetic preferences, style, refactors, and speculative improvements. The project already passed its build and browser checks.
Return {"approved":true,"diagnostics":[]} if no issue meets that bar. Otherwise return {"approved":false,"diagnostics":[{"message":"short actionable issue in the user's language","path":"optional file"}]} with at most two findings based on the supplied source.
Use the skills below as domain context within this review scope.
Skills:
${input.skills.map((skill) => `${skill.name}\n${skill.body}`).join("\n\n")}`,
          },
          {
            role: "user",
            content: JSON.stringify({
              request: input.request,
              plan: input.plan,
              recentChanges: input.recentChanges,
              codeReference: input.codeReference,
              changes: input.changes,
              verification: input.verification,
              files: changedPaths ? input.files.filter(({ path }) => changedPaths.has(path)) : input.files,
            }),
          },
        ],
      }),
      signal: AbortSignal.any([input.signal, AbortSignal.timeout(90_000)]),
    },
  ).catch((error: unknown) => {
    if (error instanceof TypeError && !input.signal.aborted) {
      throw new AgentError("MODEL_REQUEST_FAILED", "无法连接审查模型。");
    }
    throw error;
  });
  if (response.status === 401)
    throw new AgentError("MODEL_AUTH_FAILED", "DeepSeek 拒绝了当前 API 令牌。");
  if (!response.ok)
    throw new AgentError(
      "MODEL_REQUEST_FAILED",
      `审查模型请求失败（HTTP ${response.status}）。`,
    );
  const body = z
    .object({
      choices: z
        .array(z.object({ message: z.object({ content: z.string() }) }))
        .min(1),
    })
    .safeParse(await response.json().catch((error: unknown) => {
      input.signal.throwIfAborted();
      if (error instanceof SyntaxError) return null;
      if (error instanceof TypeError) {
        throw new AgentError("MODEL_REQUEST_FAILED", "未能读取审查模型的完整响应。");
      }
      throw error;
    }));
  if (!body.success)
    throw new AgentError("MODEL_INVALID_OUTPUT", "审查模型未返回可用的响应。");
  let content: unknown;
  try {
    content = JSON.parse(body.data.choices[0].message.content);
  } catch {
    throw new AgentError("MODEL_INVALID_OUTPUT", "审查角色输出不是有效 JSON。");
  }
  const parsed = reviewSchema.safeParse(content);
  if (!parsed.success)
    throw new AgentError(
      "MODEL_INVALID_OUTPUT",
      "审查角色输出不符合审查契约。",
    );
  return {
    kind: "review",
    approved: parsed.data.approved,
    diagnostics: parsed.data.diagnostics.map((diagnostic) => ({
      ...diagnostic,
      stage: "review",
    })),
  };
}
