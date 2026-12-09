import { z } from "zod";
import type { RoleInput, RoleOutput } from "../core/contracts";
import { AgentError } from "./model";
import { requestToolTurn } from "./provider";

const designSchema = z.object({
  summary: z.string().min(1).max(500),
  sections: z.array(z.string().min(1).max(300)).min(1).max(8),
  mobileConstraints: z.array(z.string().min(1).max(300)).min(1).max(6),
});

export async function designPage(input: RoleInput): Promise<RoleOutput> {
  const result = await requestToolTurn(
    [
      {
        role: "system",
        content: `Design the page structure and concrete mobile layout constraints for the user's request. Preserve existing functionality. Call submit_design with the design handoff.
Skills:
${input.skills.map((skill) => `${skill.name}\n${skill.body}`).join("\n\n")}`,
      },
      {
        role: "user",
        content: JSON.stringify({
          request: input.request,
          plan: input.plan,
          stack: input.template.stackId,
          files: input.files.map(({ path }) => path),
          recentChanges: input.recentChanges,
          codeReference: input.codeReference,
        }),
      },
    ],
    [{
      type: "function",
      function: {
        name: "submit_design",
        description: "Hand off the page structure and responsive constraints to engineering.",
        parameters: z.toJSONSchema(designSchema),
      },
    }],
    input.signal,
    input.model,
    input.onModelCall,
  );
  const call = result.tool_calls?.find((item) => item.function.name === "submit_design");
  let payload: unknown;
  try {
    if (call) payload = JSON.parse(call.function.arguments);
  } catch {
    throw new AgentError("DESIGN_INVALID", "设计角色返回的内容无法解析。");
  }
  const design = designSchema.safeParse(payload);
  if (!design.success) throw new AgentError("DESIGN_INVALID", "设计角色未提供有效的页面结构和移动端约束。");
  const { summary, sections, mobileConstraints } = design.data;
  return { kind: "context", summary, data: { sections, mobileConstraints } };
}
