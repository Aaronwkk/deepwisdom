import type { AgentRole, Runner, WorkflowDefinition } from "./contracts";
import { Registry } from "./registry";
import { staticRunner } from "../preview/static-runner";
import { reactRunner } from "../preview/react-runner";

export const runners = new Registry<Runner>();
export const roles = new Registry<AgentRole>();
export const workflows = new Registry<WorkflowDefinition>();

runners.register(staticRunner);
runners.register(reactRunner);
runners.register({ ...reactRunner, version: 2 });
