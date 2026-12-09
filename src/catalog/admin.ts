import { z } from "zod";
import type { PoolClient } from "pg";
import { skillSchema, templateSchema } from "../core/contracts";
import { runners } from "../core/extensions";
import { database, transaction } from "../db/client";
import { HttpError } from "../http/errors";
import { validateFiles } from "../preview/static-runner";

export const catalogKindSchema = z.enum(["skills", "templates"]);
export type CatalogKind = z.infer<typeof catalogKindSchema>;
const sqlKind = (kind: CatalogKind) =>
  kind === "skills" ? "skill" : "template";
const definitionSchema = (kind: CatalogKind) =>
  kind === "skills" ? skillSchema : templateSchema;

export async function catalogList(kind: CatalogKind) {
  const result = await database().query(
    `SELECT i.id, i.draft, i.revision, i.published_version AS "publishedVersion", i.enabled,
     coalesce((SELECT jsonb_agg(v.version ORDER BY v.version DESC) FROM catalog_versions v
       WHERE v.kind = i.kind AND v.item_id = i.id), '[]'::jsonb) AS versions
     FROM catalog_items i WHERE i.kind = $1 ORDER BY i.id`,
    [sqlKind(kind)],
  );
  return result.rows;
}

export async function catalogVersion(kind: CatalogKind, id: string, value: unknown) {
  const version = z.coerce.number().int().positive().parse(value);
  const result = await database().query(
    "SELECT definition FROM catalog_versions WHERE kind = $1 AND item_id = $2 AND version = $3",
    [sqlKind(kind), id, version],
  );
  if (!result.rowCount) throw new HttpError(404, "版本不存在。");
  return result.rows[0].definition;
}

export async function saveCatalogDraft(kind: CatalogKind, input: unknown) {
  const body = z
    .object({
      revision: z.number().int().nonnegative(),
      definition: z.unknown(),
    })
    .parse(input);
  const definition = definitionSchema(kind).parse(body.definition);
  await transaction(async (client) => {
    if (body.revision === 0) {
      const result = await client.query(
        "INSERT INTO catalog_items(kind,id,draft) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id",
        [sqlKind(kind), definition.id, JSON.stringify(definition)],
      );
      if (!result.rowCount) throw new HttpError(409, "该标识已存在，请刷新。");
    } else {
      const result = await client.query(
        "UPDATE catalog_items SET draft = $3, revision = revision + 1 WHERE kind = $1 AND id = $2 AND revision = $4 RETURNING id",
        [
          sqlKind(kind),
          definition.id,
          JSON.stringify(definition),
          body.revision,
        ],
      );
      if (!result.rowCount)
        throw new HttpError(409, "草稿已变更，请刷新后编辑。");
    }
  });
}

async function validateTemplate(client: PoolClient, definition: unknown) {
  const template = templateSchema.parse(definition);
  const runner = runners.resolve(template.runner);
  if (runner.stackId !== template.stackId)
    throw new HttpError(422, "运行器与技术栈不兼容。");
  const diagnostics = validateFiles(template, template.files);
  if (diagnostics.length) throw new HttpError(422, diagnostics[0].message);
  for (const ref of template.requiredSkills) {
    const required = await client.query(
      "SELECT v.definition FROM catalog_versions v JOIN catalog_items i ON i.kind = v.kind AND i.id = v.item_id WHERE v.kind = 'skill' AND v.item_id = $1 AND v.version = $2 AND i.enabled FOR SHARE OF i",
      [ref.id, ref.version],
    );
    if (!required.rowCount)
      throw new HttpError(422, `缺少已启用 Skill ${ref.id}@${ref.version}`);
    const skill = skillSchema.parse(required.rows[0].definition);
    if (
      !(
        skill.stackIds.includes("*") ||
        skill.stackIds.includes(template.stackId)
      ) ||
      !(skill.roleIds.includes("*") || skill.roleIds.includes(ref.roleId))
    ) {
      throw new HttpError(422, `Skill ${ref.id} 与技术栈或角色不兼容。`);
    }
  }
}

export async function catalogAction(
  kind: CatalogKind,
  id: string,
  input: unknown,
) {
  const body = z
    .object({
      revision: z.number().int().positive(),
      action: z.enum(["publish", "disable", "enable", "restore"]),
      version: z.number().int().positive().optional(),
    })
    .parse(input);
  await transaction(async (client) => {
    // One short catalog mutation lock keeps publish/dependency checks consistent across items.
    await client.query("SELECT pg_advisory_xact_lock(81735403)");
    const result = await client.query(
      "SELECT * FROM catalog_items WHERE kind = $1 AND id = $2 FOR UPDATE",
      [sqlKind(kind), id],
    );
    const item = result.rows[0];
    if (!item) throw new HttpError(404, "目录项不存在。");
    if (item.revision !== body.revision)
      throw new HttpError(409, "目录项已变更，请刷新。");
    let version = item.published_version;
    if (body.action === "publish") {
      const max = await client.query(
        "SELECT coalesce(max(version),0) + 1 AS next FROM catalog_versions WHERE kind = $1 AND item_id = $2",
        [sqlKind(kind), id],
      );
      version = max.rows[0].next;
      const definition = definitionSchema(kind).parse({
        ...item.draft,
        version,
      });
      if (kind === "templates") await validateTemplate(client, definition);
      await client.query(
        "INSERT INTO catalog_versions(kind,item_id,version,definition) VALUES ($1,$2,$3,$4)",
        [sqlKind(kind), id, version, JSON.stringify(definition)],
      );
    }
    if (body.action === "restore") {
      const previous = await client.query(
        "SELECT definition FROM catalog_versions WHERE kind = $1 AND item_id = $2 AND version = $3",
        [sqlKind(kind), id, body.version],
      );
      if (!previous.rowCount) throw new HttpError(422, "恢复的版本不存在。");
      if (kind === "templates")
        await validateTemplate(client, previous.rows[0].definition);
      version = body.version;
    }
    if (body.action === "disable" && kind === "skills") {
      const references = await client.query(
        `SELECT v.definition FROM catalog_items i JOIN catalog_versions v
         ON v.kind = i.kind AND v.item_id = i.id AND v.version = i.published_version
         WHERE i.kind = 'template' AND i.enabled`,
      );
      if (
        references.rows.some((row) =>
          templateSchema
            .parse(row.definition)
            .requiredSkills.some((ref) => ref.id === id),
        )
      ) {
        throw new HttpError(409, "该 Skill 被可选模板引用，请先调整模板。");
      }
    }
    if (body.action === "enable" && kind === "templates" && version) {
      const current = await client.query(
        "SELECT definition FROM catalog_versions WHERE kind = 'template' AND item_id = $1 AND version = $2",
        [id, version],
      );
      await validateTemplate(client, current.rows[0].definition);
    }
    await client.query(
      "UPDATE catalog_items SET published_version = $3, enabled = $4, revision = revision + 1 WHERE kind = $1 AND id = $2",
      [sqlKind(kind), id, version, body.action !== "disable"],
    );
  });
}
