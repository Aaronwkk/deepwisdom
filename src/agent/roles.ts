import { roles, workflows } from "../core/extensions";
import { reviewCandidate } from "./model";
import { runCodingAgent } from "./harness";
import { coordinate } from "./coordinator";
import { designPage } from "./designer";

const engineeringTools = [
  "list_files", "read_file", "write_file", "replace_in_file", "delete_file", "update_plan",
  "build_project", "inspect_preview", "finish_task",
];

roles.register({
  id: "coordinator",
  version: 1,
  capability: "plan",
  invoke: coordinate,
});

roles.register({
  id: "generator",
  version: 2,
  capability: "generate",
  tools: engineeringTools,
  invoke: (input) =>
    runCodingAgent(input, {
      id: "generator",
      instructions:
        "You are the engineering role. Build the application requested by the user and improve the existing project through concrete tool operations. Prefer replace_in_file for small edits and write_file for new files or substantial rewrites. Use the fewest files needed and finish after core requirements pass. For ambiguous browser targets, use the returned selector or correct element role instead of rewriting working UI.",
      tools: engineeringTools,
      maxTurns: 40,
    }),
});
roles.register({
  id: "reviewer",
  version: 1,
  capability: "review",
  invoke: reviewCandidate,
});
roles.register({
  id: "designer",
  version: 1,
  capability: "context",
  invoke: designPage,
});

export const followupWorkflow = {
  id: "web-app",
  version: 2,
  roles: {
    plan: { id: "coordinator", version: 1 },
    generate: { id: "generator", version: 2 },
    review: { id: "reviewer", version: 1 },
  },
  maxRepairs: 1,
};
export const designWorkflow = {
  ...followupWorkflow,
  id: "web-app-design",
  version: 1,
  preparation: [{ id: "coordinator", version: 1 }, { id: "designer", version: 1 }],
};
workflows.register(followupWorkflow);
workflows.register(designWorkflow);
