import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { EscalationListFilters, EscalationRecord } from "@shared/schemas";
import { getOpsApi } from "../lib/ops-api";

function priorityClass(priority: EscalationRecord["priority"]) {
  if (priority === "critical") {
    return "badge badge-critical";
  }
  if (priority === "urgent") {
    return "badge badge-urgent";
  }
  return "badge badge-normal";
}

const priorityRank: Record<EscalationRecord["priority"], number> = {
  critical: 0,
  urgent: 1,
  normal: 2
};

export default function EscalationCenterPage() {
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [status, setStatus] = useState<"all" | EscalationRecord["status"]>("all");
  const [priority, setPriority] = useState<"all" | EscalationRecord["priority"]>("all");

  const filters = useMemo<EscalationListFilters>(
    () => ({
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      status: status === "all" ? undefined : status,
      priority: priority === "all" ? undefined : priority,
      limit: 100
    }),
    [dateFrom, dateTo, priority, status]
  );

  const query = useQuery({
    queryKey: ["escalations", filters],
    queryFn: async () => {
      const result = await getOpsApi().escalations.list(filters);
      if (!result.ok) {
        throw new Error(result.error.message);
      }
      return [...result.data].sort((left, right) => {
        const priorityDelta = priorityRank[left.priority] - priorityRank[right.priority];
        if (priorityDelta !== 0) {
          return priorityDelta;
        }
        return right.date.localeCompare(left.date);
      });
    }
  });

  const updateMutation = useMutation({
    mutationFn: async (input: { id: string; status: "resolved" | "dismissed" }) => {
      const result = await getOpsApi().escalations.update(input);
      if (!result.ok) {
        throw new Error(result.error.message);
      }
      return result.data;
    },
    onSuccess: async () => {
      await query.refetch();
    }
  });

  return (
    <section>
      <header className="page-header">
        <div>
          <div className="eyebrow">Escalation Center</div>
          <h2 className="page-title">Review high-priority guest issues and clear the queue.</h2>
          <p className="muted mt-2 max-w-2xl text-sm leading-6">
            Critical and urgent items are surfaced first so operators can resolve risks before they expand into refunds or negative reviews.
          </p>
        </div>
      </header>

      <div className="panel mb-6 p-5">
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <label className="block">
            <span className="mb-2 block text-sm text-white/80">From</span>
            <input className="input" type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} />
          </label>
          <label className="block">
            <span className="mb-2 block text-sm text-white/80">To</span>
            <input className="input" type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} />
          </label>
          <label className="block">
            <span className="mb-2 block text-sm text-white/80">Status</span>
            <select className="select" value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
              <option value="all">All</option>
              <option value="open">Open</option>
              <option value="resolved">Resolved</option>
              <option value="dismissed">Dismissed</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-2 block text-sm text-white/80">Priority</span>
            <select className="select" value={priority} onChange={(event) => setPriority(event.target.value as typeof priority)}>
              <option value="all">All</option>
              <option value="critical">Critical</option>
              <option value="urgent">Urgent</option>
              <option value="normal">Normal</option>
            </select>
          </label>
        </div>
      </div>

      {query.isLoading ? <div className="panel p-8">Loading escalations...</div> : null}
      {query.isError ? <div className="panel p-8 text-[var(--color-danger)]">{(query.error as Error).message}</div> : null}

      <div className="space-y-4">
        {query.data?.map((record) => (
          <article key={record.id} className="panel p-5">
            <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className={priorityClass(record.priority)}>{record.priority}</span>
                  <span className="badge bg-white/10 text-white/80">{record.status}</span>
                  <span className="muted text-sm">{record.date}</span>
                </div>
                <div>
                  <h3 className="text-xl font-semibold text-white">{record.property ?? "Unknown property"}</h3>
                  <p className="mt-2 max-w-3xl text-sm leading-6 text-white/85">{record.summary}</p>
                </div>
                <div className="muted text-sm">Reason: {record.reason}</div>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={record.status !== "open" || updateMutation.isPending}
                  onClick={() => updateMutation.mutate({ id: record.id, status: "resolved" })}
                >
                  Resolve
                </button>
                <button
                  type="button"
                  className="button button-danger"
                  disabled={record.status !== "open" || updateMutation.isPending}
                  onClick={() => updateMutation.mutate({ id: record.id, status: "dismissed" })}
                >
                  Dismiss
                </button>
              </div>
            </div>
          </article>
        ))}

        {query.data?.length === 0 ? <div className="panel p-8">No escalations match the current filters.</div> : null}
      </div>
    </section>
  );
}
