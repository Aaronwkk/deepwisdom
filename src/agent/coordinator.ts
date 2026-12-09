import { z } from "zod";
import type { RoleInput, RoleOutput } from "../core/contracts";
import { requestToolTurn, type ChatMessage } from "./provider";
import { AgentError } from "./model";

const planSchema = z.object({
  title: z.string().min(1).max(200),
  steps: z.array(z.string().min(1).max(500)).min(1).max(8),
});

export async function coordinate(input: RoleInput): Promise<RoleOutput> {
  const messages: ChatMessage[] = [
    {
      role: "system",
      content:
        "You coordinate an application development task. Turn the current user request into a short plan using the supplied engineering capabilities, with observable acceptance checks, and hand it to the engineering role. Use recentChanges as background for references to earlier edits. Use submit_plan. Each step must be a plain string, not an object. The registered build and preview tools perform validation. Focus on the user's application and preserve existing functionality when editing.",
    },
    {
      role: "user",
      content: JSON.stringify({
        request: input.request,
        recentChanges: input.recentChanges,
        codeReference: input.codeReference,
        projectFiles: input.files.map((file) => file.path),
        availableTools: input.availableTools,
      }),
    },
  ];
  const tools = [
    {
      type: "function",
      function: {
        name: "submit_plan",
        description:
          "Hand the validated implementation plan to the engineering role.",
        parameters: z.toJSONSchema(planSchema),
      },
    },
  ];
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await requestToolTurn(messages, tools, input.signal, input.model);
    const call = response.tool_calls?.find(
      (item) => item.function.name === "submit_plan",
    );
    let argumentsValue: unknown = null;
    try { argumentsValue = call ? JSON.parse(call.function.arguments) : null; }
    catch { argumentsValue = null; }
    const parsed = planSchema.safeParse(argumentsValue);
    if (parsed?.success) return { kind: "plan", ...parsed.data };
    messages.push({
      role: "user",
      content:
        'Use submit_plan with {"title":"short title","steps":["first step","second step with an acceptance check"]}. All steps are strings.',
    });
  }
  throw new AgentError("PLAN_INVALID", "协调角色未能形成有效计划，请重试。");
}
