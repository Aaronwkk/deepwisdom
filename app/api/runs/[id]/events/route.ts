import { setTimeout } from "node:timers/promises";
import { z } from "zod";
import { errorResponse } from "@/http/errors";
import { eventsAfter, getRunStatus } from "@/runs/repository";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: rawId } = await context.params;
    const id = z.uuid().parse(rawId);
    await getRunStatus(id);
    const cursor =
      request.headers.get("last-event-id") ??
      new URL(request.url).searchParams.get("after") ??
      "0";
    let seq = z.coerce
      .number()
      .int()
      .nonnegative()
      .max(2_147_483_647)
      .parse(cursor);
    const encoder = new TextEncoder();
    const controller = new AbortController();
    request.signal.addEventListener("abort", () => controller.abort(), {
      once: true,
    });
    const stream = new ReadableStream({
      async start(streamController) {
        try {
          while (!controller.signal.aborted) {
            const status = await getRunStatus(id);
            const events = await eventsAfter(id, seq);
            for (const event of events) {
              streamController.enqueue(
                encoder.encode(
                  `id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event.payload)}\n\n`,
                ),
              );
              seq = event.seq;
            }
            if (
              (status === "succeeded" || status === "failed") &&
              events.length < 100
            )
              break;
            streamController.enqueue(encoder.encode(": heartbeat\n\n"));
            await setTimeout(1000, undefined, { signal: controller.signal });
          }
          if (!controller.signal.aborted) streamController.close();
        } catch (error) {
          if (!controller.signal.aborted) streamController.error(error);
        }
      },
      cancel() {
        controller.abort();
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
