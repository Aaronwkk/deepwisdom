import type { Skill, TaskKind, Template } from "../core/contracts";

function applies(
  skill: Skill,
  stackId: string,
  roleId: string,
  kind: TaskKind,
) {
  return (
    (skill.stackIds.includes(stackId) || skill.stackIds.includes("*")) &&
    (skill.roleIds.includes(roleId) || skill.roleIds.includes("*")) &&
    skill.taskKinds.includes(kind)
  );
}

/** Required versions may be retired. Dynamic matches come only from published versions. */
export function routeSkills(input: {
  template: Template;
  roleId: string;
  kind: TaskKind;
  published: Skill[];
  required: Skill[];
}): Skill[] {
  const { template, roleId, kind } = input;
  const selected = new Map<string, Skill>();
  const refs = template.requiredSkills.filter((ref) => ref.roleId === roleId);

  for (const ref of refs) {
    const skill = input.required.find(
      (item) => item.id === ref.id && item.version === ref.version,
    );
    if (!skill || !applies(skill, template.stackId, roleId, kind)) {
      throw new Error(
        `Missing compatible Skill: ${ref.id}@${ref.version} for ${roleId}`,
      );
    }
    const existing = selected.get(skill.id);
    if (existing && existing.version !== skill.version) {
      throw new Error(`Conflicting required Skill versions: ${skill.id}`);
    }
    selected.set(skill.id, skill);
  }

  const matches = input.published
    .filter((skill) => applies(skill, template.stackId, roleId, kind))
    .sort(
      (left, right) =>
        Number(right.stackIds.includes(template.stackId)) -
          Number(left.stackIds.includes(template.stackId)) ||
        left.id.localeCompare(right.id) ||
        right.version - left.version,
    );
  for (const skill of matches) {
    if (!selected.has(skill.id)) selected.set(skill.id, skill);
  }
  return [...selected.values()];
}
