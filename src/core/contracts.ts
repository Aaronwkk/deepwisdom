import { z } from "zod";
import type { CodeReference } from "../projects/code-reference";

export const versionRefSchema = z.object({
  id: z.string().min(1).max(100),
  version: z.number().int().positive(),
});
export type VersionRef = z.infer<typeof versionRefSchema>;

export const filesSchema = z
  .array(
    z.object({
      path: z.string().min(1).max(240),
      content: z.string().max(200_000),
    }),
  )
  .min(1)
  .max(100);
export type SourceFile = z.infer<typeof filesSchema>[number];
export type TaskKind = "generate" | "edit";

export const skillSchema = z.object({
  ...versionRefSchema.shape,
  name: z.string().min(1),
  description: z.string(),
  body: z.string().min(1).max(40_000),
  stackIds: z.array(z.string()).min(1),
  roleIds: z.array(z.string()).min(1),
  taskKinds: z.array(z.enum(["generate", "edit"])).min(1),
});
export type Skill = z.infer<typeof skillSchema>;

export const templateSchema = z.object({
  ...versionRefSchema.shape,
  name: z.string().min(1),
  description: z.string(),
  stackId: z.string().min(1),
  runner: versionRefSchema,
  files: filesSchema,
  writablePaths: z.array(z.string().min(1)).min(1),
  requiredSkills: z.array(
    z.object({
      ...versionRefSchema.shape,
      roleId: z.string().min(1),
    }),
  ),
});
export type Template = z.infer<typeof templateSchema>;

export interface Diagnostic {
  stage: "files" | "build" | "preview" | "review";
  message: string;
  path?: string;
  line?: number;
}

export interface BuildResult {
  artifactId: string;
  diagnostics: Diagnostic[];
}

export interface Runner {
  id: string;
  version: number;
  stackId: string;
  build(template: Template, files: SourceFile[]): Promise<BuildResult>;
}

export interface RoleInput {
  model?: ModelConfiguration;
  request: string;
  template: Template;
  files: SourceFile[];
  skills: Skill[];
  diagnostics: Diagnostic[];
  signal: AbortSignal;
  plan?: { title: string; steps: string[] };
  recentChanges?: { versionId: string; request: string | null; summary: string }[];
  codeReference?: CodeReference;
  context?: Record<string, unknown>;
  availableTools?: string[];
  emit?: (event: {
    type: string;
    message: string;
    toolName?: string;
    details?: string;
  }) => Promise<void>;
}

export type RoleOutput =
  | { kind: "plan"; title: string; steps: string[] }
  | { kind: "context"; summary: string; data: Record<string, unknown> }
  | { kind: "candidate"; files: SourceFile[]; summary: string }
  | { kind: "review"; approved: boolean; diagnostics: Diagnostic[] };

export const roleOutputSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("context"), summary: z.string().min(1).max(1000),
    data: z.record(z.string(), z.unknown()).refine((data) => JSON.stringify(data).length <= 20000),
  }),
  z.object({
    kind: z.literal("plan"),
    title: z.string().min(1).max(200),
    steps: z.array(z.string().min(1).max(500)).min(1).max(8),
  }),
  z.object({
    kind: z.literal("candidate"),
    files: filesSchema,
    summary: z.string().min(1).max(2000),
  }),
  z
    .object({
      kind: z.literal("review"),
      approved: z.boolean(),
      diagnostics: z
        .array(
          z.object({
            stage: z.enum(["files", "build", "preview", "review"]),
            message: z.string().min(1).max(4000),
            path: z.string().optional(),
            line: z.number().int().positive().optional(),
          }),
        )
        .max(30),
    })
    .refine((value) => value.approved || value.diagnostics.length > 0),
]);

export interface AgentRole {
  id: string;
  version: number;
  capability: "plan" | "context" | "generate" | "review";
  model?: ModelConfiguration;
  tools?: string[];
  invoke(input: RoleInput): Promise<RoleOutput>;
}

export interface ModelConfiguration {
  name?: string;
  baseUrl?: string;
  apiKeyEnv?: string;
}

export interface WorkflowDefinition {
  id: string;
  version: number;
  roles: { plan?: VersionRef; generate: VersionRef; review: VersionRef };
  preparation?: VersionRef[];
  maxRepairs: number;
}

export interface ExecutionManifest {
  template: VersionRef;
  runner: VersionRef;
  workflow: VersionRef;
  roles: Record<string, { role: VersionRef; skills: VersionRef[] }>;
}
