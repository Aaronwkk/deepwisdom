"use client";

import { useState } from "react";
import type { RunEvent } from "../runs/contracts";
import { summarizeRunProgress } from "../runs/presentation";

export function EventList({ events }: { events: RunEvent[] }) {
  const { steps } = summarizeRunProgress(events);
  if (!steps.length) return <p className="trace-empty">暂无已完成的步骤</p>;
  return (
    <ol className="run-events">
      {steps.map((step) => (
        <li key={step.seq}>{step.label}</li>
      ))}
    </ol>
  );
}

export function RunDetails({ runId }: { runId: string }) {
  const [events, setEvents] = useState<RunEvent[] | null>(null);
  const [error, setError] = useState("");
  return (
    <details
      className="execution-trace"
      onToggle={async (event) => {
        if (!event.currentTarget.open || events) return;
        try {
          const response = await fetch(`/api/runs/${runId}/events`);
          if (!response.ok) throw new Error("无法读取执行记录。");
          const text = await response.text();
          const parsed: RunEvent[] = [];
          for (const block of text.split("\n\n")) {
            const lines = block.split("\n");
            const data = lines.find((line) => line.startsWith("data: "));
            const id = lines.find((line) => line.startsWith("id: "));
            const type = lines.find((line) => line.startsWith("event: "));
            if (data && id && type)
              parsed.push({
                seq: Number(id.slice(4)),
                type: type.slice(7),
                payload: JSON.parse(data.slice(6)),
              });
          }
          setEvents(parsed);
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : "读取失败。");
        }
      }}
    >
      <summary>查看处理步骤</summary>
      {error ? (
        <p className="run-error">{error}</p>
      ) : events ? (
        <EventList events={events} />
      ) : (
        <p>正在读取…</p>
      )}
    </details>
  );
}
