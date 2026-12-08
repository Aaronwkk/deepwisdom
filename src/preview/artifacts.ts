import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import { filesSchema, type SourceFile } from "../core/contracts";

function artifactPath(id: string): string {
  z.uuid().parse(id);
  return resolve(process.env.ARTIFACT_DIR ?? ".data/artifacts", id);
}

export async function writeArtifact(files: SourceFile[]): Promise<string> {
  const id = randomUUID();
  const target = artifactPath(id);
  const staging = `${target}.tmp`;
  await mkdir(staging, { recursive: true });
  try {
    await writeFile(`${staging}/files.json`, JSON.stringify(files), {
      flag: "wx",
    });
    await rename(staging, target);
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
  return id;
}

export async function readArtifactFile(
  id: string,
  path: string,
): Promise<SourceFile | undefined> {
  const files = filesSchema.parse(
    JSON.parse(await readFile(`${artifactPath(id)}/files.json`, "utf8")),
  );
  return files.find((file) => file.path === path);
}

export async function discardArtifact(id: string): Promise<void> {
  await rm(artifactPath(id), { recursive: true, force: true });
}
