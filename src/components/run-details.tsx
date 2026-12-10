"use client";

import { useState } from "react";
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

export function RunDetails({ active, events }: { active: boolean; events: RunEvent[] }) {
  const [open, setOpen] = useState<boolean>();
  return (
    <details className="execution-trace" open={open ?? active} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>计划与进展</summary>
      <EventList events={events} active={active} />
    </details>
  );
}
