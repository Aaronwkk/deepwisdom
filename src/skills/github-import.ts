import { parseDocument } from "yaml";
import { skillSchema, type Skill } from "../core/contracts";

const fileLimit = 160_000;

function parseGithubLink(url: string) {
  const match = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/blob\/([^/?#]+)\/([^?#]+)(?:#L\d+(?:-L\d+)?)?$/.exec(url);
  if (!match) throw new Error("请输入公开 GitHub 仓库中 SKILL.md 的文件链接。");
  const [, owner, repo, ref, path] = match;
  const segments = path.split("/").map((segment) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      throw new Error("GitHub 文件路径格式不正确。");
    }
  });
  if ([owner, repo, ref].some((name) => name === "." || name === "..") ||
      segments.at(-1) !== "SKILL.md" ||
      segments.some((segment) => !segment || segment === "." || segment === ".." || /[/\\\x00-\x1f]/.test(segment))) {
    throw new Error("GitHub 链接必须指向 SKILL.md。");
  }
  return { owner, repo, ref, segments };
}

async function readGithubText(url: string, limit: number) {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Accept: "text/plain" },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new Error("暂时无法连接 GitHub，请重试。");
  }
  if (response.status === 404) throw new Error("找不到公开文件。分支名称包含斜杠时，请使用提交永久链接。");
  if (!response.ok || !response.body) throw new Error("GitHub 暂时无法提供该文件。");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new Error("导入内容超出大小限制。");
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    if (error instanceof Error) throw error;
    throw new Error("读取 GitHub 文件失败，请重试。");
  } finally {
    reader.releaseLock();
  }
}

export async function previewGithubSkill(url: string): Promise<Skill> {
  const { owner, repo, ref, segments } = parseGithubLink(url);
  const commitUrl = "https://api.github.com/repos/" + owner + "/" + repo + "/commits/" + encodeURIComponent(ref);
  const commit = /^[a-f0-9]{40}$/i.test(ref)
    ? ref
    : JSON.parse(await readGithubText(commitUrl, 1_000_000)).sha;
  if (typeof commit !== "string" || !/^[a-f0-9]{40}$/i.test(commit))
    throw new Error("无法确认 GitHub 文件的提交版本。");

  const encodedPath = segments.map(encodeURIComponent).join("/");
  const markdown = await readGithubText(
    "https://raw.githubusercontent.com/" + owner + "/" + repo + "/" + commit + "/" + encodedPath,
    fileLimit,
  );
  const frontmatter = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(markdown);
  if (!frontmatter) throw new Error("SKILL.md 缺少 YAML 元数据。");
  const document = parseDocument(frontmatter[1]);
  if (document.errors.length) throw new Error("SKILL.md 元数据格式不正确。");
  const name = document.get("name");
  const description = document.get("description");
  const license = document.get("license");
  const result = skillSchema.safeParse({
    id: typeof name === "string" ? name.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 100) : "",
    version: 1,
    name,
    description,
    body: markdown.slice(frontmatter[0].length).trim(),
    stackIds: ["static"],
    roleIds: ["reviewer"],
    taskKinds: ["generate"],
    source: {
      repository: owner + "/" + repo,
      path: segments.join("/"),
      commit,
      ...(typeof license === "string" ? { license } : {}),
    },
  });
  if (!result.success) throw new Error("SKILL.md 需要有效的名称、说明和正文，正文最多 40,000 字符。");
  return result.data;
}
