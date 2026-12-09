import { z } from "zod";
import type { RoleInput, RoleOutput } from "../core/contracts";
import { AgentError } from "./model";
import { requestToolTurn, type ChatMessage } from "./provider";

const designSchema = z.object({
  summary: z.string().min(1).max(500),
  sections: z.array(z.string().min(1).max(300)).min(1).max(8),
  mobileConstraints: z.array(z.string().min(1).max(300)).min(1).max(6),
});

export async function designPage(input: RoleInput): Promise<RoleOutput> {
  const messages: ChatMessage[] = [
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
  ];
  const tools = [{
    type: "function",
    function: {
      name: "submit_design",
      description: "Hand off the page structure and responsive constraints to engineering.",
      parameters: z.toJSONSchema(designSchema),
    },
  }];
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await requestToolTurn(messages, tools, input.signal, input.model, input.onModelCall);
    const call = result.tool_calls?.find((item) => item.function.name === "submit_design");
    let payload: unknown;
    try { if (call) payload = JSON.parse(call.function.arguments); }
    catch { payload = undefined; }
    const design = designSchema.safeParse(payload);
    if (design.success) {
      const { summary, sections, mobileConstraints } = design.data;
      return { kind: "context", summary, data: { sections, mobileConstraints } };
    }
    messages.push({
      role: "user",
      content: 'Call submit_design with a valid JSON object such as {"summary":"Short summary","sections":["Main screen"],"mobileConstraints":["Keep controls within reach"]}. Use the actual request to fill in each field.',
    });
  }
  throw new AgentError("DESIGN_INVALID", "两次页面设计结果均无法使用。");
}
