import type { SourceFile } from "../core/contracts";
import { newId } from "../storage/local";

const artifacts = new Map<string, SourceFile[]>();

export async function writeArtifact(files: SourceFile[]) {
  const id = newId();
  artifacts.set(id, files);
  return id;
}

export function getArtifact(id: string) {
  const files = artifacts.get(id);
  if (!files) throw new Error("预览产物已失效，请重新构建。");
  return files;
}

export async function discardArtifact(id: string) {
  artifacts.delete(id);
}
