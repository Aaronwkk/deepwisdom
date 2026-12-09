import { z } from "zod";
import type { RoleInput, RoleOutput } from "../core/contracts";
import { planSchema } from "../core/contracts";
import { requestToolTurn, type ChatMessage } from "./provider";
import { AgentError } from "./model";

const coordinationPlan = planSchema.required({ deliverables: true });

export async function coordinate(input: RoleInput): Promise<RoleOutput> {
  const messages: ChatMessage[] = [
    {
      role: "system",
      content:
        "Turn the current user request into a short plan and call submit_plan. Use recentChanges as background. Steps are plain strings for implementation. The title and deliverables are shown directly to the user. Write them in the language of the request and focus on what the user will see or be able to do. For example: '按标签和关键词筛选文章' or '打开文章后返回列表，保留筛选条件'. Keep file names, implementation details and tool names out of the title, deliverables and browser check descriptions. When the request or established UI gives stable labels and expected behavior, add reproducible browser checks. Each check starts with a fresh page and includes its own setup and an assertion. For sorting, add distinct rows and assert their order, using the row names. For retained filtering, assert the relevant rows appear and disappear. Use labels from the request or prior changes, and specify any new labels in the plan so engineering can implement them. Omit browser checks when selectors or expected results cannot be determined reliably. Preserve existing functionality." +
        (input.skills.length ? "\nSkills:\n" + input.skills.map((skill) => `${skill.name}\n${skill.body}`).join("\n\n") : ""),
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
        parameters: z.toJSONSchema(coordinationPlan),
      },
    },
  ];
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await requestToolTurn(messages, tools, input.signal, input.model, input.onModelCall);
    const call = response.tool_calls?.find(
      (item) => item.function.name === "submit_plan",
    );
    let argumentsValue: unknown = null;
    try { argumentsValue = call ? JSON.parse(call.function.arguments) : null; }
    catch { argumentsValue = null; }
    const parsed = coordinationPlan.safeParse(argumentsValue);
    if (parsed?.success) return { kind: "plan", ...parsed.data };
    messages.push({
      role: "user",
      content:
        'Use submit_plan with {"title":"short title","steps":["implementation step"],"deliverables":["feature the user can see or use"]}. All steps and deliverables are strings.',
    });
  }
  throw new AgentError("PLAN_INVALID", "协调角色未能形成有效计划，请重试。");
}
