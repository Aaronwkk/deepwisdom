import { staticSkills, staticTemplate } from "../src/templates/static";
import { reactSkills, reactTemplate } from "../src/templates/react";
import { database, transaction } from "../src/db/client";

async function seed() {
  await transaction(async (client) => {
    for (const [kind, definition] of [
      ...staticSkills.map((skill) => ["skill", skill] as const),
      ...reactSkills.map((skill) => ["skill", skill] as const),
      ["template", staticTemplate] as const,
      ["template", reactTemplate] as const,
    ]) {
      await client.query(
        "INSERT INTO catalog_items(kind, id, draft) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
        [kind, definition.id, JSON.stringify(definition)],
      );
      await client.query(
        "INSERT INTO catalog_versions(kind, item_id, version, definition) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
        [kind, definition.id, definition.version, JSON.stringify(definition)],
      );
      await client.query(
        `UPDATE catalog_items SET published_version = $3, draft = $4, revision = revision + 1
         WHERE kind = $1 AND id = $2 AND enabled AND
         (published_version IS NULL OR (published_version = $3 - 1 AND draft =
           (SELECT definition FROM catalog_versions WHERE kind = $1 AND item_id = $2 AND version = $3 - 1)))`,
        [kind, definition.id, definition.version, JSON.stringify(definition)],
      );
    }
  });
  console.log("Static and React templates with role Skills are available.");
}

seed()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Seed failed");
    process.exitCode = 1;
  })
  .finally(() => database().end());
