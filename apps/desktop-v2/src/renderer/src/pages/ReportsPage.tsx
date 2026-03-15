import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { DailyReport, MonthlyReport, ReportGenerateInput, WeeklyReport } from "@shared/schemas";
import { getOpsApi } from "../lib/ops-api";

type ReportTab = "daily" | "weekly" | "monthly";
type ReportRecord = DailyReport | WeeklyReport | MonthlyReport;

const tabOptions: Array<{ label: string; value: ReportTab }> = [
  { label: "Daily", value: "daily" },
  { label: "Weekly", value: "weekly" },
  { label: "Monthly", value: "monthly" }
];

function isWeeklyReport(report: ReportRecord): report is WeeklyReport {
  return "weekStart" in report;
}

function isMonthlyReport(report: ReportRecord): report is MonthlyReport {
  return "monthLabel" in report;
}

function getTodayIso() {
  return new Date().toISOString().slice(0, 10);
}

function getWeekStartIso(dateValue: string) {
  const date = new Date(`${dateValue}T00:00:00`);
  const day = date.getDay();
  const offset = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + offset);
  return date.toISOString().slice(0, 10);
}

function formatCurrency(value: number, currency: string) {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    maximumFractionDigits: 0
  }).format(value ?? 0);
}

function reportTitle(report: ReportRecord) {
  if (isMonthlyReport(report)) {
    return report.monthLabel;
  }
  if (isWeeklyReport(report)) {
    return `${report.weekStart} to ${report.weekEnd}`;
  }
  return report.date;
}

function ReportHistory({
  tab,
  selectedId,
  onSelect
}: {
  tab: ReportTab;
  selectedId?: string;
  onSelect: (report: ReportRecord) => void;
}) {
  const historyQuery = useQuery({
    queryKey: ["report-history", tab],
    queryFn: async () => {
      const result =
        tab === "daily"
          ? await getOpsApi().reports.listDailyHistory({ limit: 12 })
          : tab === "weekly"
            ? await getOpsApi().reports.listWeeklyHistory({ limit: 12 })
            : await getOpsApi().reports.listMonthlyHistory({ limit: 12 });

      if (!result.ok) {
        throw new Error(result.error.message);
      }
      return result.data as ReportRecord[];
    }
  });

  return (
    <aside className="panel panel-strong p-4">
      <div className="eyebrow">History</div>
      <div className="mt-4 space-y-2">
        {historyQuery.isLoading ? <div className="muted text-sm">Loading history...</div> : null}
        {historyQuery.isError ? (
          <div className="text-sm text-[var(--color-danger)]">{(historyQuery.error as Error).message}</div>
        ) : null}
        {historyQuery.data?.map((report) => {
          const active = report.id === selectedId;
          return (
            <button
              key={report.id}
              type="button"
              className={`w-full rounded-2xl border px-4 py-3 text-left transition ${
                active ? "border-white/30 bg-white/10" : "border-white/10 bg-white/5"
              }`}
              onClick={() => onSelect(report)}
            >
              <div className="text-sm font-semibold text-white">{reportTitle(report)}</div>
              <div className="muted mt-1 text-xs">{report.status}</div>
            </button>
          );
        })}
      </div>
    </aside>
  );
}

function ReportView({ report }: { report?: ReportRecord }) {
  if (!report) {
    return <div className="panel p-8">Generate a report or choose one from history.</div>;
  }

  if (isMonthlyReport(report)) {
    return (
      <div className="panel p-6">
        <div className="page-header !mb-6">
          <div>
            <div className="eyebrow">Monthly Report</div>
            <h3 className="mt-2 text-2xl font-semibold">{report.monthLabel}</h3>
          </div>
          <div className="text-right text-sm text-white/80">
            <div>Total revenue {formatCurrency(report.totalRevenue, report.currency)}</div>
            <div className="muted mt-1">Average response rate {report.avgResponseRate.toFixed(1)}%</div>
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <div className="panel panel-strong p-4">
            <div className="eyebrow">Occupancy</div>
            <div className="mt-3 text-2xl font-semibold">{report.avgOccupancyRate.toFixed(1)}%</div>
          </div>
          <div className="panel panel-strong p-4">
            <div className="eyebrow">Issues</div>
            <div className="mt-3 text-2xl font-semibold">{report.totalIssues}</div>
          </div>
          <div className="panel panel-strong p-4">
            <div className="eyebrow">Escalations</div>
            <div className="mt-3 text-2xl font-semibold">{report.totalEscalations}</div>
          </div>
          <div className="panel panel-strong p-4">
            <div className="eyebrow">Satisfaction</div>
            <div className="mt-3 text-2xl font-semibold">{report.satisfactionScore.toFixed(1)}</div>
          </div>
        </div>
        <div className="mt-6 grid gap-4 xl:grid-cols-2">
          <div className="panel panel-strong p-4">
            <div className="eyebrow">Change vs prior month</div>
            <div className="mt-4 space-y-2 text-sm">
              <div>Revenue {report.revenueChangePercent?.toFixed(1) ?? "0.0"}%</div>
              <div>Occupancy {report.occupancyChangePercent?.toFixed(1) ?? "0.0"}%</div>
              <div>Issues {report.issueChangePercent?.toFixed(1) ?? "0.0"}%</div>
            </div>
          </div>
          <div className="panel panel-strong p-4">
            <div className="eyebrow">AI Summary</div>
            <p className="mt-4 text-sm leading-6 text-white/85">{report.summaryText ?? "No summary generated."}</p>
          </div>
        </div>
      </div>
    );
  }

  if (isWeeklyReport(report)) {
    return (
      <div className="panel p-6">
        <div className="page-header !mb-6">
          <div>
            <div className="eyebrow">Weekly Report</div>
            <h3 className="mt-2 text-2xl font-semibold">{report.weekStart} to {report.weekEnd}</h3>
          </div>
          <div className="text-right text-sm text-white/80">
            <div>Total revenue {formatCurrency(report.totalRevenue, report.currency)}</div>
            <div className="muted mt-1">Average response time {report.avgResponseTimeMinutes.toFixed(0)} min</div>
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <div className="panel panel-strong p-4">
            <div className="eyebrow">Average Occupancy</div>
            <div className="mt-3 text-2xl font-semibold">{report.avgOccupancyRate.toFixed(1)}%</div>
          </div>
          <div className="panel panel-strong p-4">
            <div className="eyebrow">Check-ins</div>
            <div className="mt-3 text-2xl font-semibold">{report.totalCheckIns}</div>
          </div>
          <div className="panel panel-strong p-4">
            <div className="eyebrow">Issues</div>
            <div className="mt-3 text-2xl font-semibold">{report.totalIssues}</div>
          </div>
          <div className="panel panel-strong p-4">
            <div className="eyebrow">Open Escalations</div>
            <div className="mt-3 text-2xl font-semibold">{report.openEscalations}</div>
          </div>
        </div>
        <div className="mt-6 panel panel-strong p-4">
          <div className="eyebrow">Daily Breakdown</div>
          <div className="mt-4 space-y-2">
            {report.days.map((day: WeeklyReport["days"][number]) => (
              <div key={day.date} className="flex items-center justify-between rounded-2xl bg-white/5 px-4 py-3 text-sm">
                <span>{day.date}</span>
                <span>{formatCurrency(day.revenue, report.currency)}</span>
                <span>{day.occupancyRate.toFixed(1)}% occ</span>
                <span>{day.issues} issues</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="panel p-6">
      <div className="page-header !mb-6">
        <div>
          <div className="eyebrow">Daily Report</div>
          <h3 className="mt-2 text-2xl font-semibold">{report.date}</h3>
        </div>
        <div className="text-right text-sm text-white/80">
          <div>Total revenue {formatCurrency(report.totalRevenue, report.currency)}</div>
          <div className="muted mt-1">Average response time {report.avgResponseTimeMinutes.toFixed(0)} min</div>
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="panel panel-strong p-4">
          <div className="eyebrow">Occupancy</div>
          <div className="mt-3 text-2xl font-semibold">{report.occupancyRate.toFixed(1)}%</div>
        </div>
        <div className="panel panel-strong p-4">
          <div className="eyebrow">Response Rate</div>
          <div className="mt-3 text-2xl font-semibold">{report.responseRate.toFixed(1)}%</div>
        </div>
        <div className="panel panel-strong p-4">
          <div className="eyebrow">Open Issues</div>
          <div className="mt-3 text-2xl font-semibold">{report.openIssues}</div>
        </div>
        <div className="panel panel-strong p-4">
          <div className="eyebrow">Escalations</div>
          <div className="mt-3 text-2xl font-semibold">{report.totalEscalations}</div>
        </div>
      </div>
      <div className="mt-6 grid gap-4 xl:grid-cols-2">
        <div className="panel panel-strong p-4">
          <div className="eyebrow">Issue Mix</div>
          <div className="mt-4 space-y-2 text-sm">
            {Object.entries(report.issuesByCategory as Record<string, number>).map(([category, count]) => (
              <div key={category} className="flex items-center justify-between rounded-2xl bg-white/5 px-4 py-3">
                <span>{category}</span>
                <span>{count}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="panel panel-strong p-4">
          <div className="eyebrow">AI Summary</div>
          <p className="mt-4 text-sm leading-6 text-white/85">{report.summaryText ?? "No summary generated."}</p>
        </div>
      </div>
    </div>
  );
}

export default function ReportsPage() {
  const [tab, setTab] = useState<ReportTab>("daily");
  const [selectedReport, setSelectedReport] = useState<ReportRecord | undefined>();
  const [date, setDate] = useState(getTodayIso());
  const [weekStart, setWeekStart] = useState(getWeekStartIso(getTodayIso()));
  const [month, setMonth] = useState(String(new Date().getMonth() + 1).padStart(2, "0"));
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [withAiSummary, setWithAiSummary] = useState(false);

  useEffect(() => {
    setSelectedReport(undefined);
  }, [tab]);

  const generateInput = useMemo<ReportGenerateInput>(() => {
    if (tab === "weekly") {
      return { type: tab, weekStart, withAiSummary };
    }
    if (tab === "monthly") {
      return { type: tab, month: Number(month), year: Number(year), withAiSummary };
    }
    return { type: tab, date, withAiSummary };
  }, [date, month, tab, weekStart, withAiSummary, year]);

  const generateMutation = useMutation({
    mutationFn: async (input: ReportGenerateInput) => {
      const result = await getOpsApi().reports.generate(input);
      if (!result.ok) {
        throw new Error(result.error.message);
      }
      return result.data as ReportRecord;
    },
    onSuccess: (report) => setSelectedReport(report)
  });

  return (
    <section>
      <header className="page-header">
        <div>
          <div className="eyebrow">Reports</div>
          <h2 className="page-title">Generate operating reports for any reporting window.</h2>
          <p className="muted mt-2 max-w-2xl text-sm leading-6">
            Daily, weekly, and monthly summaries combine occupancy, revenue, issue volume, escalations, and response-rate performance.
          </p>
        </div>
      </header>

      <div className="mb-6 flex flex-wrap gap-2">
        {tabOptions.map((option) => {
          const active = option.value === tab;
          return (
            <button
              key={option.value}
              type="button"
              className={`button ${active ? "button-primary" : "button-secondary"}`}
              onClick={() => setTab(option.value)}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      <div className="grid gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">
        <div className="space-y-6">
          <div className="panel p-5">
            <div className="eyebrow">Generate</div>
            <div className="mt-4 space-y-4">
              {tab === "daily" ? (
                <label className="block">
                  <span className="mb-2 block text-sm text-white/80">Date</span>
                  <input className="input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
                </label>
              ) : null}
              {tab === "weekly" ? (
                <label className="block">
                  <span className="mb-2 block text-sm text-white/80">Week start</span>
                  <input
                    className="input"
                    type="date"
                    value={weekStart}
                    onChange={(event) => setWeekStart(event.target.value)}
                  />
                </label>
              ) : null}
              {tab === "monthly" ? (
                <div className="grid gap-4 md:grid-cols-2">
                  <label className="block">
                    <span className="mb-2 block text-sm text-white/80">Month</span>
                    <select className="select" value={month} onChange={(event) => setMonth(event.target.value)}>
                      {Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, "0")).map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-2 block text-sm text-white/80">Year</span>
                    <input className="input" type="number" value={year} onChange={(event) => setYear(event.target.value)} />
                  </label>
                </div>
              ) : null}

              <label className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm">
                <span>Include AI summary</span>
                <input type="checkbox" checked={withAiSummary} onChange={(event) => setWithAiSummary(event.target.checked)} />
              </label>

              <button
                type="button"
                className="button button-primary w-full"
                onClick={() => generateMutation.mutate(generateInput)}
                disabled={generateMutation.isPending}
              >
                {generateMutation.isPending ? "Generating..." : "Generate Report"}
              </button>

              {generateMutation.isError ? (
                <div className="text-sm text-[var(--color-danger)]">{(generateMutation.error as Error).message}</div>
              ) : null}
            </div>
          </div>

          <ReportHistory tab={tab} selectedId={selectedReport?.id} onSelect={setSelectedReport} />
        </div>

        <ReportView report={selectedReport} />
      </div>
    </section>
  );
}
