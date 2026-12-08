import { roles, workflows } from "../core/extensions";
import { callModel } from "./model";

roles.register({
  id: "generator",
  version: 1,
  capability: "generate",
  invoke: (input) => callModel("generate", input),
});
roles.register({
  id: "reviewer",
  version: 1,
  capability: "review",
  invoke: (input) => callModel("review", input),
});
workflows.register({
  id: "web-app",
  version: 1,
  roles: {
    generate: { id: "generator", version: 1 },
    review: { id: "reviewer", version: 1 },
  },
  maxRepairs: 1,
});
