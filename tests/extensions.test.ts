import assert from "node:assert/strict";
import { test } from "node:test";
import { staticSkills, staticTemplate } from "../src/templates/static";
import { routeSkills } from "../src/skills/router";
import { Registry } from "../src/core/registry";

test("routing pins required versions and isolates stacks and roles", () => {
  const newer = { ...staticSkills[0], version: staticSkills[0].version + 1 };
  const result = routeSkills({
    template: staticTemplate,
    roleId: "generator",
    kind: "generate",
    published: [
      newer,
      staticSkills[1],
      {
        ...newer,
        id: "react-only",
        stackIds: ["react"],
      },
    ],
    required: staticSkills,
  });
  assert.deepEqual(
    result.map(({ id, version }) => ({ id, version })),
    [{ id: "static-generate", version: staticSkills[0].version }],
  );
});

test("required Skill absence or incompatibility fails before a role executes", () => {
  assert.throws(
    () =>
      routeSkills({
        template: staticTemplate,
        roleId: "generator",
        kind: "generate",
        published: staticSkills,
        required: [],
      }),
    /Missing compatible Skill/,
  );
  assert.throws(
    () =>
      routeSkills({
        template: staticTemplate,
        roleId: "generator",
        kind: "generate",
        published: [],
        required: [{ ...staticSkills[0], roleIds: ["reviewer"] }],
      }),
    /Missing compatible Skill/,
  );
});

test("registry resolves exact versions and rejects ambiguous registration", () => {
  const registry = new Registry<{ id: string; version: number }>();
  registry.register({ id: "role", version: 1 });
  assert.equal(registry.resolve({ id: "role", version: 1 }).id, "role");
  assert.throws(
    () => registry.resolve({ id: "role", version: 2 }),
    /Missing registration/,
  );
  assert.throws(
    () => registry.register({ id: "role", version: 1 }),
    /Duplicate registration/,
  );
});
