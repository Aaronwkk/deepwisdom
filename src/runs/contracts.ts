import { z } from "zod";
import { filesSchema } from "../core/contracts";

export const runRequestSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("generate"),
    requestId: z.uuid(),
    baseVersionId: z.uuid(),
    request: z.string().trim().min(1).max(12_000),
  }),
  z.object({
    kind: z.literal("edit"),
    requestId: z.uuid(),
    baseVersionId: z.uuid(),
    files: filesSchema,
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
  resultVersionId: string | null;
}

export interface RunEvent {
  seq: number;
  type: string;
  payload: { stage?: string; roleId?: string; message: string };
}
