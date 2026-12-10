import { z } from "zod";
import { filesSchema, type ExecutionManifest } from "../core/contracts";
import { newId } from "../storage/local";
import { codeReferenceSchema } from "../projects/code-reference";

export const runRequestSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("generate"),
    requestId: z.uuid(),
    baseVersionId: z.uuid(),
    request: z.string().trim().min(1).max(12_000),
    workflow: z.enum(["followup", "design"]).optional(),
    codeReference: codeReferenceSchema.optional(),
    selection: z
      .object({
        versionId: z.uuid(),
        elementId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
        text: z.string().max(3000),
      })
      .optional(),
  }),
  z.object({
    kind: z.literal("edit"),
    requestId: z.uuid(),
    baseVersionId: z.uuid(),
    files: filesSchema,
    draftRevision: z.number().int().positive().optional(),
  }),
]);
export type RunRequest = z.infer<typeof runRequestSchema>;
export type RunStatus = "queued" | "running" | "succeeded" | "failed";

export interface RunView {
  id: string;
  kind: RunRequest["kind"];
  status: RunStatus;
  request: string;
  errorCode: string | null;
  errorMessage: string | null;
  resultVersionId: string | null;
  summary: string | null;
}

export interface RunEvent {
  seq: number;
  type: string;
  payload: {
    stage?: string;
    roleId?: string;
    toolName?: string;
    details?: string;
    durationMs?: number;
    modelCalls?: number;
    attempt?: number;
    plan?: { title: string; deliverables: string[] };
    progress?: { completed: string[]; next: string };
    message: string;
  };
}


export interface StoredRun extends RunView {
  input: RunRequest;
  events: RunEvent[];
  manifest?: ExecutionManifest;
}

export function queuedRun(input: RunRequest): StoredRun {
  return {
    id: newId(),
    kind: input.kind,
    status: "queued",
    input,
    events: [{ seq: 1, type: "queued", payload: { message: "任务已排队" } }],
    request: input.kind === "generate" ? input.request : "应用手工修改",
    errorCode: null,
    errorMessage: null,
    resultVersionId: null,
    summary: null,
  };
}
