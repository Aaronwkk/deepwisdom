import { z } from "zod";
import { database } from "../src/db/client";

async function report() {
  const projectIds = z.array(z.uuid()).min(1).parse(process.argv.slice(2));
  const { rows } = await database().query(
    `SELECT r.id, r.status, r.error_code,
       round(extract(epoch FROM (r.updated_at - r.created_at)) * 1000)::integer AS "elapsedMs",
       count(e.seq) FILTER (WHERE e.type = 'repair_requested')::integer AS repairs,
       count(e.seq) FILTER (WHERE e.type = 'tool_failed')::integer AS "toolFailures",
       max(e.payload->>'stage') FILTER (WHERE e.type = 'failed') AS "failedStage",
       coalesce(sum((e.payload->>'modelCalls')::integer), 0)::integer AS "modelCalls",
       coalesce(json_agg(e.payload ORDER BY e.seq)
         FILTER (WHERE e.type IN ('stage_completed','stage_failed') AND e.payload ? 'roleId'), '[]') AS roles
     FROM runs r LEFT JOIN run_events e ON e.run_id = r.id
     WHERE r.project_id = ANY($1::uuid[]) AND r.status IN ('succeeded', 'failed')
     GROUP BY r.id ORDER BY r.created_at`,
    [projectIds],
  );
  console.log(JSON.stringify({
    firstPass: rows.filter((run) => run.status === "succeeded" && run.repairs === 0).length,
    repaired: rows.filter((run) => run.status === "succeeded" && run.repairs > 0).length,
    failed: rows.filter((run) => run.status === "failed").length,
    runs: rows,
  }, null, 2));
}

report().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => database().end());
