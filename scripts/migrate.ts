import { readFile, readdir } from "node:fs/promises";
import { database, transaction } from "../src/db/client";

async function migrate() {
  await transaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(81735401)");
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const files = (await readdir("migrations"))
      .filter((file) => file.endsWith(".sql"))
      .sort();
    for (const file of files) {
      const applied = await client.query(
        "SELECT 1 FROM schema_migrations WHERE name = $1",
        [file],
      );
      if (applied.rowCount) continue;
      await client.query(await readFile(`migrations/${file}`, "utf8"));
      await client.query("INSERT INTO schema_migrations(name) VALUES ($1)", [
        file,
      ]);
      console.log(`Applied ${file}`);
    }
  });
}

migrate()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Migration failed");
    process.exitCode = 1;
  })
  .finally(() => database().end());
