import { staticSkills, staticTemplate } from "../src/templates/static";
import { database, transaction } from "../src/db/client";

async function seed() {
  await transaction(async (client) => {
    for (const [kind, definition] of [
      ...staticSkills.map((skill) => ["skill", skill] as const),
      ["template", staticTemplate] as const,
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
        "UPDATE catalog_items SET published_version = $3 WHERE kind = $1 AND id = $2 AND published_version IS NULL",
        [kind, definition.id, definition.version],
      );
    }
  });
  console.log("Static template and role Skills are available.");
}

seed()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Seed failed");
    process.exitCode = 1;
  })
  .finally(() => database().end());
