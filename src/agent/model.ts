import { z } from "zod";
import {
  filesSchema,
  type RoleInput,
  type RoleOutput,
} from "../core/contracts";

const candidateSchema = z.object({
  files: filesSchema,
  summary: z.string().min(1).max(2000),
});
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

export async function callModel(
  capability: "generate" | "review",
  input: RoleInput,
): Promise<RoleOutput> {
  const { MODEL_API_KEY, MODEL_NAME, MODEL_BASE_URL } = process.env;
  if (!MODEL_API_KEY || !MODEL_NAME || !MODEL_BASE_URL) {
    throw new AgentError(
      "MODEL_NOT_CONFIGURED",
      "请配置 MODEL_BASE_URL、MODEL_NAME 和 MODEL_API_KEY 后重试。",
    );
  }
  const instruction =
    capability === "generate"
      ? 'Return a JSON object with "summary" (string) and "files" (array of path/content). Return the complete project file set, preserving unmodified files and working behavior. Use relative local assets. Editable text needs stable data-edit-id attributes.'
      : 'Independently review the candidate against the request. Return a JSON object with "approved" (boolean) and "diagnostics" (array of message, optional path and line). Rejection requires specific actionable issues. Do not claim to have executed code.';
  const messages = [
    {
      role: "system",
      content: `You are the ${capability} role in an application builder. ${instruction}\nApply these Skills:\n${input.skills.map((skill) => `## ${skill.name}\n${skill.body}`).join("\n\n")}`,
    },
    {
      role: "user",
      content: JSON.stringify({
        request: input.request,
        template: {
          stackId: input.template.stackId,
          writablePaths: input.template.writablePaths,
        },
        files: input.files,
        diagnostics: input.diagnostics,
      }),
    },
  ];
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
        response_format: { type: "json_object" },
      }),
      signal: AbortSignal.any([input.signal, AbortSignal.timeout(90_000)]),
    },
  );
  if (!response.ok) {
    throw new AgentError(
      "MODEL_REQUEST_FAILED",
      `模型服务请求失败（HTTP ${response.status}）。`,
    );
  }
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
    throw new AgentError("MODEL_INVALID_OUTPUT", "模型输出不是有效 JSON。");
  }
  if (capability === "generate") {
    const candidate = candidateSchema.safeParse(content);
    if (!candidate.success)
      throw new AgentError(
        "MODEL_INVALID_OUTPUT",
        "生成角色输出不符合文件契约。",
      );
    return { kind: "candidate", ...candidate.data };
  }
  const review = reviewSchema.safeParse(content);
  if (!review.success)
    throw new AgentError(
      "MODEL_INVALID_OUTPUT",
      "审查角色输出不符合审查契约。",
    );
  return {
    kind: "review",
    approved: review.data.approved,
    diagnostics: review.data.diagnostics.map((diagnostic) => ({
      ...diagnostic,
      stage: "review",
    })),
  };
}
