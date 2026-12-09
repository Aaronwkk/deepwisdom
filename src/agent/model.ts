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
      .max(30),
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
  const MODEL_API_KEY = input.model?.apiKey ?? process.env[input.model?.apiKeyEnv ?? "MODEL_API_KEY"];
  const MODEL_NAME = input.model?.name ?? process.env.MODEL_NAME;
  const MODEL_BASE_URL = input.model?.baseUrl ?? process.env.MODEL_BASE_URL;
  if (!MODEL_API_KEY || !MODEL_NAME || !MODEL_BASE_URL) {
    throw new AgentError("MODEL_NOT_CONFIGURED", "请配置模型服务。");
  }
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
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: `Independently review the candidate against the user's requirements and agreed plan.
Return a JSON object {"approved":true,"diagnostics":[]} when the requirements are satisfied, or {"approved":false,"diagnostics":[{"message":"specific issue","path":"optional file"}]}.
Review actual source and report concrete issues. Do not invent additional product requirements or claim to have executed code. Identical text on different elements is allowed.
Use recentChanges as background for interpreting references in the current request.
Review the reported file changes and tool evidence against the plan's checks. Independently assess the source. The server will replay browser checks on the final artifact.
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
              context: input.context,
              files: input.files,
              diagnostics: input.diagnostics,
            }),
          },
        ],
      }),
      signal: AbortSignal.any([input.signal, AbortSignal.timeout(90_000)]),
    },
  );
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
    .parse(await response.json());
  let content: unknown;
  try {
    content = JSON.parse(body.choices[0].message.content);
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
