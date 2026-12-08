import { database } from "../db/client";
import {
  templateSchema,
  type Template,
  type VersionRef,
} from "../core/contracts";
import { HttpError } from "../http/errors";

export async function listTemplates(): Promise<Template[]> {
  const result = await database().query(
    `SELECT v.definition FROM catalog_items i
     JOIN catalog_versions v ON v.kind = i.kind AND v.item_id = i.id AND v.version = i.published_version
     WHERE i.kind = 'template' AND i.enabled ORDER BY i.id`,
  );
  return result.rows.map((row) => templateSchema.parse(row.definition));
}

export async function getTemplate(ref: VersionRef): Promise<Template> {
  const result = await database().query(
    "SELECT definition FROM catalog_versions WHERE kind = 'template' AND item_id = $1 AND version = $2",
    [ref.id, ref.version],
  );
  if (!result.rowCount) throw new HttpError(404, "模板版本不存在。");
  return templateSchema.parse(result.rows[0].definition);
}
