import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function SummaryHistoryPage(): JSX.Element {
  const [date, setDate] = useState(todayIsoDate());

  const historyQuery = useQuery({
    queryKey: ["summary-history-page", date],
    queryFn: async () => {
      const response = await window.opsApi.summary.listHistory({ date, limit: 120 });
      if (!response.ok) throw new Error(response.error.message);
      return response.data;
    }
  });

  return (
    <section className="space-y-4">
      <header>
        <h2 className="text-2xl font-semibold">Summary History</h2>
        <p className="text-sm text-muted">Browse generated daily summaries and review status/export state.</p>
      </header>

      <div className="rounded-lg border border-slate-200 bg-panel p-4 dark:border-slate-800">
        <label className="text-sm">
          Date
          <input
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className="ml-2 rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900"
          />
        </label>
      </div>

      <article className="rounded-lg border border-slate-200 bg-panel p-4 dark:border-slate-800">
        <div className="space-y-3">
          {historyQuery.isLoading ? <p className="text-sm text-muted">Loading summaries...</p> : null}
          {historyQuery.error ? <p className="text-sm text-red-600">Failed to load summary history.</p> : null}
          {(historyQuery.data ?? []).map((item) => (
            <div key={item.id} className="rounded border border-slate-200 p-3 text-sm dark:border-slate-700">
              <p className="font-semibold">{item.summaryDate} | {item.generationStatus}</p>
              <p>Reviewed: {item.reviewedFlag ? "Yes" : "No"} | Exported: {item.exportedFlag ? "Yes" : "No"}</p>
              <p>Occupancy: {item.occupancyPercent.toFixed(2)}% | ANR: {item.anr.toFixed(2)}</p>
              <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-slate-50 p-2 text-xs dark:bg-slate-900">
                {item.editedSummaryText ?? item.generatedSummaryText}
              </pre>
            </div>
          ))}
          {(historyQuery.data ?? []).length === 0 ? <p className="text-sm text-muted">No history rows found.</p> : null}
        </div>
      </article>
    </section>
  );
}
