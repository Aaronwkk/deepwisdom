"use client";

import { useEffect, useState } from "react";
import type { RunEvent } from "../runs/contracts";
import { summarizeRunProgress } from "../runs/presentation";

function EventList({ events, active }: { events: RunEvent[]; active: boolean }) {
  const { plan, steps } = summarizeRunProgress(events);
  return (
    <>
      {plan && (
        <div className="run-plan">
          <strong>本次计划</strong>
          <p>{plan.title}</p>
          {plan.deliverables.length > 0 && (
            <ul>
              {plan.deliverables.map((item, index) => <li key={index}>{item}</li>)}
            </ul>
          )}
        </div>
      )}
      <div role={active ? "log" : undefined} aria-label="任务进展">
        {steps.length > 0 && (
          <ul className="run-events">
            {steps.map((step) => <li key={step.seq}>{step.label}</li>)}
          </ul>
        )}
      </div>
    </>
  );
}

export function RunDetails({ runId, active, liveEvents }: {
  runId: string;
  active: boolean;
  liveEvents: RunEvent[];
}) {
  const [open, setOpen] = useState(active);
  const [history, setHistory] = useState<RunEvent[]>();
  const [error, setError] = useState("");
  const lastEvent = liveEvents.at(-1)?.type;
  const liveComplete = lastEvent === "version_committed" || lastEvent === "failed";

  useEffect(() => {
    if (!open || active || liveComplete || history) return;
    const controller = new AbortController();
    setError("");
    async function loadHistory() {
      try {
        const response = await fetch(`/api/runs/${runId}/events`, { signal: controller.signal });
        if (!response.ok) throw new Error("暂时无法读取进展。");
        const text = await response.text();
        const events: RunEvent[] = [];
        for (const block of text.split("\n\n")) {
          const lines = block.split("\n");
          const data = lines.find((line) => line.startsWith("data: "));
          const id = lines.find((line) => line.startsWith("id: "));
          const type = lines.find((line) => line.startsWith("event: "));
          if (data && id && type) {
            events.push({
              seq: Number(id.slice(4)),
              type: type.slice(7),
              payload: JSON.parse(data.slice(6)),
            });
          }
        }
        if (!controller.signal.aborted) setHistory(events);
      } catch {
        if (!controller.signal.aborted) setError("暂时无法读取进展。");
      }
    }
    void loadHistory();
    return () => controller.abort();
  }, [runId, open, active, liveComplete, history]);

  return (
    <details className="execution-trace" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>计划与进展</summary>
      <EventList events={history ?? liveEvents} active={active} />
      {error && <p className="run-error">{error}</p>}
      {!error && !active && !liveComplete && !history && <p>正在读取进展…</p>}
    </details>
  );
}
