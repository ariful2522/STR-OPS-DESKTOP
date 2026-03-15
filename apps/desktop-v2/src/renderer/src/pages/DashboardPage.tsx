import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { DashboardOverview } from "@shared/ipc";
import type { Period } from "@shared/schemas";
import { getOpsApi } from "../lib/ops-api";

const periodOptions: Array<{ label: string; value: Period }> = [
  { label: "Today", value: "today" },
  { label: "This Week", value: "week" },
  { label: "This Month", value: "month" }
];

function formatCurrency(amount: number, currency: string) {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    maximumFractionDigits: 0
  }).format(amount ?? 0);
}

function formatPercent(value: number) {
  return `${(value ?? 0).toFixed(1)}%`;
}

function formatMinutes(value: number) {
  return `${(value ?? 0).toFixed(0)} min`;
}

function PipelineStatus({ overview }: { overview: DashboardOverview }) {
  const statusTone =
    overview.pipelineStatus === "failed"
      ? "text-[var(--color-danger)]"
      : overview.pipelineStatus === "running"
        ? "text-[var(--color-warning)]"
        : "text-[var(--color-positive)]";

  return (
    <div className="panel mt-6 flex flex-col gap-4 p-5 md:flex-row md:items-center md:justify-between">
      <div>
        <div className="eyebrow">Pipeline Status</div>
        <div className={`mt-2 text-lg font-semibold ${statusTone}`}>{overview.pipelineStatus}</div>
      </div>
      <div className="grid gap-3 text-sm text-white/85 md:grid-cols-2 xl:grid-cols-3">
        <div>
          <div className="muted">Last sync</div>
          <div>{overview.lastSyncAt ?? "Not synced yet"}</div>
        </div>
        <div>
          <div className="muted">Last pipeline</div>
          <div>{overview.lastPipelineAt ?? "No runs yet"}</div>
        </div>
        <div>
          <div className="muted">Open escalations</div>
          <div>{overview.openEscalations}</div>
        </div>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const [period, setPeriod] = useState<Period>("today");
  const query = useQuery({
    queryKey: ["dashboard", period],
    queryFn: async () => {
      const result = await getOpsApi().dashboard.getOverview({ period });
      if (!result.ok) {
        throw new Error(result.error.message);
      }
      return result.data;
    },
    refetchInterval: 30_000
  });

  const overview = query.data;
  const periodLabel = useMemo(
    () => periodOptions.find((option) => option.value === period)?.label ?? "Today",
    [period]
  );

  return (
    <section>
      <header className="page-header">
        <div>
          <div className="eyebrow">Performance Snapshot</div>
          <h2 className="page-title">Operational health for {periodLabel.toLowerCase()}.</h2>
          <p className="muted mt-2 max-w-2xl text-sm leading-6">
            Track revenue, occupancy, guest-response performance, and escalation pressure from a single live dashboard.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {periodOptions.map((option) => {
            const active = option.value === period;
            return (
              <button
                key={option.value}
                type="button"
                className={`button ${active ? "button-primary" : "button-secondary"}`}
                onClick={() => setPeriod(option.value)}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </header>

      {query.isLoading ? <div className="panel p-8">Loading overview...</div> : null}
      {query.isError ? <div className="panel p-8 text-[var(--color-danger)]">{(query.error as Error).message}</div> : null}

      {overview ? (
        <>
          <div className="kpi-grid">
            <article className="metric-card">
              <div className="eyebrow">Revenue</div>
              <div className="value">{formatCurrency(overview.totalRevenue, overview.currency)}</div>
              <p className="muted mt-2 text-sm">Average nightly revenue {formatCurrency(overview.anr, overview.currency)}</p>
            </article>
            <article className="metric-card">
              <div className="eyebrow">Occupancy</div>
              <div className="value">{formatPercent(overview.occupancyRate)}</div>
              <p className="muted mt-2 text-sm">Check-ins {overview.checkIns} and check-outs {overview.checkOuts}</p>
            </article>
            <article className="metric-card">
              <div className="eyebrow">Response Rate</div>
              <div className="value">{formatPercent(overview.responseRate)}</div>
              <p className="muted mt-2 text-sm">Average response time {formatMinutes(overview.avgResponseTimeMinutes)}</p>
            </article>
            <article className="metric-card">
              <div className="eyebrow">Conversation Load</div>
              <div className="value">{overview.totalConversations}</div>
              <p className="muted mt-2 text-sm">Critical escalations {overview.criticalEscalations}</p>
            </article>
          </div>

          <div className="secondary-grid mt-4">
            <article className="panel p-5">
              <div className="eyebrow">Check-ins</div>
              <div className="mt-3 text-2xl font-semibold">{overview.checkIns}</div>
            </article>
            <article className="panel p-5">
              <div className="eyebrow">Check-outs</div>
              <div className="mt-3 text-2xl font-semibold">{overview.checkOuts}</div>
            </article>
            <article className="panel p-5">
              <div className="eyebrow">Open Issues</div>
              <div className="mt-3 text-2xl font-semibold">{overview.openIssues}</div>
              <p className="muted mt-2 text-sm">Total issues {overview.totalIssues}</p>
            </article>
            <article className="panel p-5">
              <div className="eyebrow">Critical Escalations</div>
              <div className="mt-3 text-2xl font-semibold text-[var(--color-danger)]">{overview.criticalEscalations}</div>
              <p className="muted mt-2 text-sm">Urgent escalations {overview.urgentEscalations}</p>
            </article>
          </div>

          <PipelineStatus overview={overview} />
        </>
      ) : null}
    </section>
  );
}
