import { z } from "zod";
import type { SourceFile } from "../core/contracts";

const line = z.number().int().positive().max(200_001);

export const codeReferenceSchema = z.object({
  versionId: z.uuid(),
  path: z.string().min(1).max(240),
  lines: z.object({
    start: line,
    end: line,
    text: z.string().min(1).max(12_000),
  }).refine(({ start, end }) => start <= end).optional(),
});

export type CodeReference = z.infer<typeof codeReferenceSchema>;
export type CodeLocation = Omit<CodeReference, "versionId">;

export function matchesCodeReference(files: SourceFile[], reference: CodeLocation): boolean {
  const file = files.find(({ path }) => path === reference.path);
  if (!file) return false;
  if (!reference.lines) return true;
  const { start, end, text } = reference.lines;
  const lines = file.content.split(/\r\n|\n|\r/);
  return start <= end && end <= lines.length &&
    lines.slice(start - 1, end).join("\n") === text;
}
