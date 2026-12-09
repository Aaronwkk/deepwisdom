import { z } from "zod";
import type { RoleInput, SourceFile, VerificationEvidence } from "../core/contracts";
import { Registry } from "../core/registry";
import { runners } from "../core/extensions";
import { isWritablePath } from "../projects/paths";
import { validateFiles } from "../preview/static-runner";
import { discardArtifact } from "../preview/artifacts";
import { browserActionSchema, PreviewSession, previewViewportSchema } from "../preview/verify";

export interface ToolContext {
  input: RoleInput;
  files: SourceFile[];
  revision: number;
  builtRevision: number;
  verifiedRevision: number;
  verification?: VerificationEvidence;
  artifactId: string;
  finished: string | null;
  preview?: PreviewSession;
}

export interface AgentTool {
  id: string;
  version: number;
  description: string;
  schema: z.ZodType;
  execute(value: unknown, context: ToolContext): Promise<unknown>;
}

export const tools = new Registry<AgentTool>();

export function registerTool<T extends z.ZodType>(definition: {
  name: string;
  description: string;
  schema: T;
  execute: (value: z.infer<T>, context: ToolContext) => Promise<unknown>;
}) {
  tools.register({
    id: definition.name,
    version: 1,
    description: definition.description,
    schema: definition.schema,
    execute: (value, context) =>
      definition.execute(definition.schema.parse(value), context),
  });
}

registerTool({
  name: "list_files",
  description:
    "List the current project files and their sizes. Paths are relative to this project.",
  schema: z.object({}),
  async execute(_value, context) {
    return context.files.map((file) => ({
      path: file.path,
      size: file.content.length,
      writable: isWritablePath(context.input.template, file.path),
    }));
  },
});
registerTool({
  name: "read_file",
  description: "Read one project file before modifying it.",
  schema: z.object({
    path: z.string().min(1).max(240),
    offset: z.number().int().nonnegative().default(0),
    limit: z.number().int().min(1).max(24000).default(16000),
  }),
  async execute({ path, offset, limit }, context) {
    const file = context.files.find((item) => item.path === path);
    if (!file) throw new Error("Project file not found");
    const content = file.content.slice(offset, offset + limit);
    return {
      path,
      offset,
      content,
      nextOffset: offset + content.length,
      remaining: Math.max(0, file.content.length - offset - content.length),
    };
  },
});
registerTool({
  name: "write_file",
  description:
    "Create or replace a project source file. Existing files should be read first. This changes the working candidate, and requires fresh build and preview verification.",
  schema: z.object({
    path: z.string().min(1).max(240),
    content: z.string().max(200_000),
  }),
  async execute(file, context) {
    if (!isWritablePath(context.input.template, file.path))
      throw new Error("This project path is not writable");
    const files = [
      ...context.files.filter((item) => item.path !== file.path),
      file,
    ];
    const diagnostics = validateFiles(context.input.template, files);
    if (diagnostics.length) throw new Error(diagnostics[0].message);
    context.files = files;
    context.revision++;
    return { path: file.path, revision: context.revision };
  },
});
registerTool({
  name: "replace_in_file",
  description: "Apply a targeted literal replacement in a project file. Read the file first. The exact occurrence count must match, so an outdated or ambiguous patch fails without changing the file.",
  schema: z.object({
    path: z.string().min(1).max(240),
    search: z.string().min(1).max(20000),
    replacement: z.string().max(40000),
    expectedOccurrences: z.number().int().min(1).max(10).default(1),
  }),
  async execute({ path, search, replacement, expectedOccurrences }, context) {
    if (!isWritablePath(context.input.template, path)) throw new Error("This project path is not writable");
    const current = context.files.find((file) => file.path === path);
    if (!current) throw new Error("Project file not found");
    const parts = current.content.split(search);
    if (parts.length - 1 !== expectedOccurrences) throw new Error("Patch occurrence count does not match. Read the current file and choose a unique target.");
    const files = context.files.map((file) => file.path === path ? { ...file, content: parts.join(replacement) } : file);
    const diagnostics = validateFiles(context.input.template, files);
    if (diagnostics.length) throw new Error(diagnostics[0].message);
    context.files = files;
    context.revision++;
    return { path, replaced: expectedOccurrences, revision: context.revision };
  },
});

registerTool({
  name: "delete_file",
  description:
    "Delete a writable source file that is no longer needed. Required project entry files cannot be deleted.",
  schema: z.object({ path: z.string().min(1).max(240) }),
  async execute({ path }, context) {
    if (
      !isWritablePath(context.input.template, path) ||
      context.input.template.files.some((file) => file.path === path)
    )
      throw new Error("Cannot delete this project entry");
    context.files = context.files.filter((file) => file.path !== path);
    context.revision++;
    return { deleted: path };
  },
});
registerTool({
  name: "update_plan",
  description:
    "Update the user's live progress with newly completed features and the next user-facing step. Use the language of the request and describe visible outcomes and user journeys.",
  schema: z.object({
    completed: z.array(z.string().max(300)).max(8),
    next: z.string().max(500),
  }),
  async execute(value, context) {
    await context.input.emit?.({
      type: "plan_updated",
      message: [...value.completed.map((item) => `✓ ${item}`), value.next].join(
        "\n",
      ),
      progress: value,
    });
    return value;
  },
});
registerTool({
  name: "build_project",
  description:
    "Run the registered project's build/check command. Returns compiler diagnostics. Read errors and fix source files before retrying.",
  schema: z.object({}),
  async execute(_value, context) {
    context.builtRevision = -1;
    context.verifiedRevision = -1;
    context.verification = undefined;
    await context.preview?.close();
    context.preview = undefined;
    if (context.artifactId) await discardArtifact(context.artifactId);
    context.artifactId = "";
    const result = await runners
      .resolve(context.input.template.runner)
      .build(context.input.template, context.files);
    context.artifactId = result.artifactId;
    context.builtRevision = result.diagnostics.length ? -1 : context.revision;
    return {
      passed: result.diagnostics.length === 0,
      diagnostics: result.diagnostics,
    };
  },
});
registerTool({
  name: "inspect_preview",
  description:
    "Observe and interact with the current build in a real browser. Call with no actions for a snapshot, or batch a short sequence of related actions. The page state persists, including actions completed before a failure. Use reset for a fresh page, or use the returned text and selectors to correct the failed action. Use selectors for duplicate names and the link role for anchors.",
  schema: z.object({
    actions: z.array(browserActionSchema).max(12).default([]),
    viewport: previewViewportSchema.optional(),
    reset: z.boolean().default(false),
  }),
  async execute({ actions, viewport, reset }, context) {
    if (!context.artifactId || context.builtRevision !== context.revision)
      throw new Error("Build the latest project revision first");
    const targetViewport = viewport ?? context.preview?.viewport ?? { width: 1280, height: 900 };
    if (reset || !context.preview || context.preview.artifactId !== context.artifactId ||
      context.preview.viewport.width !== targetViewport.width ||
      context.preview.viewport.height !== targetViewport.height) {
      await context.preview?.close();
      context.preview = undefined;
      context.verifiedRevision = -1;
      context.verification = undefined;
      context.preview = await PreviewSession.open(context.artifactId, context.input.signal, targetViewport);
    }
    context.verifiedRevision = -1;
    context.verification = undefined;
    const observation = await context.preview.inspect(actions, 2_000);
    if (!observation.diagnostics.length) {
      context.verifiedRevision = context.revision;
      context.verification = {
        checkedActions: observation.checkedActions,
        viewport: observation.viewport,
      };
    }
    return { passed: observation.diagnostics.length === 0, ...observation };
  },
});
registerTool({
  name: "finish_task",
  description:
    "Summarize what changed for the user and any user-visible limitations in the language of the request. Omit file names and tool output. Call after building and inspecting the latest candidate.",
  schema: z.object({ summary: z.string().min(1).max(600) }),
  async execute({ summary }, context) {
    if (context.verifiedRevision !== context.revision)
      throw new Error(
        "Build and inspect the latest candidate successfully before finishing",
      );
    context.finished = summary;
    return { readyForReview: true };
  },
});
