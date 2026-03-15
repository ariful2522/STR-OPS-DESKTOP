import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function EscalationCenterPage(): JSX.Element {
  const [date, setDate] = useState(todayIsoDate());
  const [statusText, setStatusText] = useState("");

  const listQuery = useQuery({
    queryKey: ["escalations", date],
    queryFn: async () => {
      const response = await window.opsApi.escalations.list({ date, limit: 150 });
      if (!response.ok) throw new Error(response.error.message);
      return response.data;
    }
  });

  const evaluateMutation = useMutation({
    mutationFn: async () => {
      const response = await window.opsApi.escalations.evaluate({ date });
      if (!response.ok) throw new Error(response.error.message);
      return response.data;
    },
    onSuccess: (data) => {
      setStatusText(`Escalation evaluation complete. Created ${data.created} new escalations.`);
      void listQuery.refetch();
    },
    onError: (error) => setStatusText(`Evaluate failed: ${(error as Error).message}`)
  });

  const resolveMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await window.opsApi.escalations.update({ id, status: "resolved" });
      if (!response.ok) throw new Error(response.error.message);
      return response.data;
    },
    onSuccess: () => void listQuery.refetch()
  });

  return (
    <section className="space-y-4">
      <header>
        <h2 className="text-2xl font-semibold">Escalation Center</h2>
        <p className="text-sm text-muted">View urgent incidents and resolve escalation workflows.</p>
      </header>

      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-panel p-4 dark:border-slate-800">
        <label className="text-sm">
          Date
          <input
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className="ml-2 rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900"
          />
        </label>
        <button
          type="button"
          className="rounded bg-accent px-4 py-2 text-white"
          onClick={() => evaluateMutation.mutate()}
          disabled={evaluateMutation.isPending}
        >
          {evaluateMutation.isPending ? "Evaluating..." : "Evaluate Escalations"}
        </button>
        <span className="text-sm text-muted">{statusText}</span>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {(["critical", "urgent", "normal"] as const).map((priority) => (
          <article key={priority} className="rounded-lg border border-slate-200 bg-panel p-4 dark:border-slate-800">
            <h3 className="mb-3 text-lg font-semibold capitalize">{priority}</h3>
            <div className="space-y-2">
              {(listQuery.data ?? [])
                .filter((item) => item.priority === priority)
                .map((item) => (
                  <div key={item.id} className="rounded border border-slate-200 p-3 text-sm dark:border-slate-700">
                    <p className="font-semibold">{item.reason}</p>
                    <p>Status: {item.status}</p>
                    <p>Detected: {new Date(item.detectedAt).toLocaleString()}</p>
                    {item.status !== "resolved" ? (
                      <button
                        type="button"
                        className="mt-2 rounded border border-slate-300 px-2 py-1 text-xs"
                        onClick={() => resolveMutation.mutate(item.id)}
                      >
                        Mark Resolved
                      </button>
                    ) : null}
                  </div>
                ))}
              {(listQuery.data ?? []).filter((item) => item.priority === priority).length === 0 ? (
                <p className="text-sm text-muted">No {priority} escalations.</p>
              ) : null}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
