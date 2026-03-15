import { useQuery } from "@tanstack/react-query";

const metrics = [
  { key: "occupancyPercent", label: "Occupancy %" },
  { key: "anr", label: "ANR" },
  { key: "checkinsCount", label: "Check-ins" },
  { key: "checkoutsCount", label: "Check-outs" },
  { key: "guestIssuesCount", label: "Guest Issues" },
  { key: "maintenanceItemsCount", label: "Maintenance" },
  { key: "cleanerIssuesCount", label: "Cleaner Issues" },
  { key: "newReviewsCount", label: "New Reviews" },
  { key: "escalationsCount", label: "Escalations" },
  { key: "unresolvedCount", label: "Unresolved" }
] as const;

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timeoutId: number | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeoutId = window.setTimeout(() => reject(new Error(message)), timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (typeof timeoutId === "number") {
      window.clearTimeout(timeoutId);
    }
  }
}

export function DashboardPage(): JSX.Element {
  const query = useQuery({
    queryKey: ["dashboard-overview"],
    retry: false,
    queryFn: async () => {
      if (!window.opsApi?.dashboard) {
        throw new Error("Desktop API bridge unavailable. Please open this app in the Electron window.");
      }
      const response = await withTimeout(
        window.opsApi.dashboard.getOverview({ date: new Date().toISOString().slice(0, 10) }),
        10_000,
        "Dashboard request timed out after 10s"
      );
      if (!response.ok) {
        throw new Error(response.error.message);
      }
      return response.data;
    }
  });

  if (query.isLoading) {
    return <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">Loading dashboard...</div>;
  }

  if (query.error) {
    return (
      <div className="rounded-lg border border-red-300 bg-red-50 p-4 text-red-700">
        Failed to load dashboard data: {(query.error as Error).message}
      </div>
    );
  }

  return (
    <section className="space-y-4">
      <header>
        <h2 className="text-2xl font-semibold">Operations Dashboard</h2>
        <p className="text-sm text-muted">Daily operational snapshot and pipeline status.</p>
      </header>

      <div className="grid gap-4 md:grid-cols-3">
        <article className="rounded-lg border border-slate-200 bg-panel p-4 dark:border-slate-800">
          <p className="text-sm text-muted">Summary Generation</p>
          <p className="mt-2 text-lg font-semibold">{query.data?.summaryGenerationStatus}</p>
        </article>
        <article className="rounded-lg border border-slate-200 bg-panel p-4 dark:border-slate-800">
          <p className="text-sm text-muted">Latest Sync</p>
          <p className="mt-2 text-lg font-semibold">{query.data?.latestSyncStatus}</p>
        </article>
        <article className="rounded-lg border border-slate-200 bg-panel p-4 dark:border-slate-800">
          <p className="text-sm text-muted">AI Extraction</p>
          <p className="mt-2 text-lg font-semibold">{query.data?.aiExtractionStatus}</p>
        </article>
      </div>

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-5">
        {metrics.map((metric) => (
          <article key={metric.key} className="rounded-lg border border-slate-200 bg-panel p-4 dark:border-slate-800">
            <p className="text-sm text-muted">{metric.label}</p>
            <p className="mt-2 text-2xl font-semibold">{query.data?.[metric.key]}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
