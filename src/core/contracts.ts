import { z } from "zod";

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
  request: string;
  template: Template;
  files: SourceFile[];
  skills: Skill[];
  diagnostics: Diagnostic[];
  signal: AbortSignal;
}

export type RoleOutput =
  | { kind: "candidate"; files: SourceFile[]; summary: string }
  | { kind: "review"; approved: boolean; diagnostics: Diagnostic[] };

export interface AgentRole {
  id: string;
  version: number;
  capability: "generate" | "review";
  invoke(input: RoleInput): Promise<RoleOutput>;
}

export interface WorkflowDefinition {
  id: string;
  version: number;
  roles: { generate: VersionRef; review: VersionRef };
  maxRepairs: number;
}

export interface ExecutionManifest {
  template: VersionRef;
  runner: VersionRef;
  workflow: VersionRef;
  roles: Record<string, { role: VersionRef; skills: VersionRef[] }>;
}
