import { z } from "zod";
import { skillSchema, templateSchema, type Skill, type Template } from "../core/contracts";
import { runners } from "../core/extensions";
import { validateFiles } from "../preview/static-runner";
import { reactSkills, reactTemplate } from "../templates/react";
import { staticSkills, staticTemplate } from "../templates/static";
import { readLocal, updateLocal } from "../storage/local";

export type CatalogKind = "skills" | "templates";
type Definition = Skill | Template;
type Item = {
  draft: Definition;
  revision: number;
  publishedVersion: number | null;
  enabled: boolean;
  history: Definition[];
};

const key = "catalog";
type Catalog = Record<CatalogKind, Item[]>;
const kinds = { skills: skillSchema, templates: templateSchema };
const defaults = (): Catalog => ({
  skills: [...staticSkills, ...reactSkills].map(seed),
  templates: [staticTemplate, reactTemplate].map(seed),
});

function seed(definition: Definition): Item {
  return {
    draft: definition, revision: 1, publishedVersion: definition.version,
    enabled: true, history: [definition],
  };
}

function catalog() {
  return readLocal<Catalog>(key) ?? defaults();
}

function mutate(update: (items: Catalog) => void) {
  return updateLocal<Catalog, void>(key, (value = defaults()) => {
    update(value);
    return { value, result: undefined };
  });
}

export function catalogList(kind: CatalogKind) {
  return catalog()[kind]
    .map(({ draft, revision, enabled, publishedVersion, history }) => ({
      id: draft.id, draft, revision, enabled, publishedVersion, versions: history.map(({ version }) => version),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function catalogVersion(kind: CatalogKind, id: string, version: number) {
  const definition = catalog()[kind].find(({ draft }) => draft.id === id)
    ?.history.find((item) => item.version === version);
  if (!definition) throw new Error("版本不存在。");
  return definition;
}

function published(items: Item[]) {
  return items.flatMap(({ enabled, history, publishedVersion }) => {
    const definition = enabled && history.find(({ version }) => version === publishedVersion);
    return definition ? [definition] : [];
  });
}

export function listTemplates(): Template[] {
  return published(catalog().templates).map((item) => templateSchema.parse(item));
}

export function listSkills(): Skill[] {
  return published(catalog().skills).map((item) => skillSchema.parse(item));
}

export function requiredSkills(template: Template): Skill[] {
  const items = catalog().skills;
  return template.requiredSkills.flatMap((ref) => {
    const skill = items.find(({ draft }) => draft.id === ref.id)?.history.find(({ version }) => version === ref.version);
    return skill ? [skillSchema.parse(skill)] : [];
  });
}

export function saveCatalogDraft(kind: CatalogKind, revision: number, input: unknown) {
  const definition = kinds[kind].parse(input);
  return mutate((items) => {
    const item = items[kind].find(({ draft }) => draft.id === definition.id);
    if (!item && revision === 0) {
      items[kind].push({ draft: definition, revision: 1, enabled: true, publishedVersion: null, history: [] });
      return;
    }
    if (!item || revision !== item.revision) throw new Error("目录项已变更，请刷新后编辑。");
    item.draft = definition;
    item.revision++;
  });
}

function validateTemplate(definition: Definition, items: Catalog) {
  const template = templateSchema.parse(definition);
  if (runners.resolve(template.runner).stackId !== template.stackId)
    throw new Error("运行器与技术栈不兼容。");
  const diagnostics = validateFiles(template, template.files);
  if (diagnostics.length) throw new Error(diagnostics[0].message);
  for (const ref of template.requiredSkills) {
    const item = items.skills.find(({ draft, enabled }) => enabled && draft.id === ref.id);
    const definition = item?.history.find(({ version }) => version === ref.version);
    if (!definition) throw new Error(`缺少已启用 Skill ${ref.id}@${ref.version}`);
    const skill = skillSchema.parse(definition);
    if (!(skill.stackIds.includes("*") || skill.stackIds.includes(template.stackId)) ||
      !(skill.roleIds.includes("*") || skill.roleIds.includes(ref.roleId))) {
      throw new Error(`Skill ${ref.id} 与技术栈或角色不兼容。`);
    }
  }
}

export const catalogActions = z.enum(["publish", "disable", "enable", "restore"]);

export function catalogAction(kind: CatalogKind, id: string, revision: number, action: z.infer<typeof catalogActions>, version?: number) {
  return mutate((items) => {
    const item = items[kind].find(({ draft }) => draft.id === id);
    if (!item || item.revision !== revision) throw new Error("目录项已变更，请刷新。");
    if (action === "disable" && kind === "skills" && published(items.templates).some((definition) =>
      templateSchema.parse(definition).requiredSkills.some((ref) => ref.id === id),
    )) throw new Error("该 Skill 被可选模板引用，请先调整模板。");

    if (action === "publish") {
      const next = (item.history[0]?.version ?? 0) + 1;
      const definition = kinds[kind].parse({ ...item.draft, version: next });
      if (kind === "templates") validateTemplate(definition, items);
      item.history.unshift(definition);
      item.publishedVersion = next;
    } else if (action === "restore" || (action === "enable" && item.publishedVersion)) {
      const definition = item.history.find(({ version: entry }) =>
        entry === (action === "restore" ? version : item.publishedVersion),
      );
      if (!definition) throw new Error("恢复的版本不存在。");
      if (kind === "templates") validateTemplate(definition, items);
      item.publishedVersion = definition.version;
    }
    item.enabled = action !== "disable";
    item.revision++;
  });
}
