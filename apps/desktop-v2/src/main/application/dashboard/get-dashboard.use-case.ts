import { readCollection } from "../../infra/db/local-json.store";
import { getResponseRateForRange } from "../response-rate/response-rate.service";
import { getRevenueForRange } from "../revenue/revenue.service";
import { listEscalations } from "../escalations/escalations.service";
import { listExtractedEvents } from "../extraction/extraction.service";
import { getLastSyncLog } from "../hostaway/hostaway-sync.service";
import { getSchedulerStatus } from "../../scheduler/scheduler.service";
import { DateTime } from "luxon";
import type { DailyMetrics } from "../../../shared/schemas";
import type { DashboardOverview } from "../../../shared/ipc";

const TZ = "Europe/London";

function today(): string {
  return DateTime.now().setZone(TZ).toISODate() ?? new Date().toISOString().slice(0, 10);
}

function avg(nums: number[]): number {
  if (!nums.length) return 0;
  return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10;
}

export async function getDashboardOverview(period: "today" | "week" | "month"): Promise<DashboardOverview> {
  const dt = DateTime.now().setZone(TZ);
  const todayStr = dt.toISODate()!;

  let dateFrom: string;
  let dateTo: string;

  if (period === "today") {
    dateFrom = dateTo = todayStr;
  } else if (period === "week") {
    dateFrom = dt.startOf("week").toISODate()!;
    dateTo = todayStr;
  } else {
    dateFrom = dt.startOf("month").toISODate()!;
    dateTo = todayStr;
  }

  const [allMetrics, events, escalations, revenueRange, responseData, lastSync, schedulerStatus] =
    await Promise.all([
      readCollection<DailyMetrics>("daily_metrics"),
      listExtractedEvents({ dateFrom, dateTo }),
      listEscalations({ dateFrom, dateTo }),
      getRevenueForRange(dateFrom, dateTo),
      getResponseRateForRange(dateFrom, dateTo),
      getLastSyncLog(),
      getSchedulerStatus()
    ]);

  const periodMetrics: DailyMetrics[] = allMetrics.filter(
    (metric: DailyMetrics) => metric.date >= dateFrom && metric.date <= dateTo
  );

  const occupancyRate = avg(periodMetrics.map((metric: DailyMetrics) => metric.occupancyRate).filter((value: number) => value > 0));
  const checkIns = periodMetrics.reduce((sum: number, metric: DailyMetrics) => sum + metric.checkIns, 0);
  const checkOuts = periodMetrics.reduce((sum: number, metric: DailyMetrics) => sum + metric.checkOuts, 0);
  const totalRevenue = revenueRange.reduce((sum: number, revenue) => sum + revenue.totalRevenue, 0);
  const allAnr = periodMetrics.filter((metric: DailyMetrics) => metric.anr > 0).map((metric: DailyMetrics) => metric.anr);
  const anr = avg(allAnr);
  const currency = revenueRange[0]?.currency ?? periodMetrics[0]?.currency ?? "GBP";

  const openIssues = events.filter((event) => event.status === "open").length;
  const criticalIssues = events.filter((event) => event.severity === "critical").length;
  const criticalEscalations = escalations.filter((escalation) => escalation.priority === "critical" && escalation.status === "open").length;
  const urgentEscalations = escalations.filter((escalation) => escalation.priority === "urgent" && escalation.status === "open").length;
  const openEscalations = escalations.filter((escalation) => escalation.status === "open").length;

  const pipelineStatus = schedulerStatus.currentlyRunning
    ? "running"
    : schedulerStatus.lastRunStatus === "success"
    ? "success"
    : schedulerStatus.lastRunStatus === "failed"
    ? "failed"
    : "idle";

  return {
    period,
    totalRevenue: Math.round(totalRevenue * 100) / 100,
    currency,
    occupancyRate,
    anr,
    checkIns,
    checkOuts,
    responseRate: responseData.avgResponseRate,
    avgResponseTimeMinutes: responseData.avgResponseTimeMinutes,
    totalConversations: responseData.totalConversations,
    totalIssues: events.length,
    openIssues,
    criticalIssues,
    criticalEscalations,
    urgentEscalations,
    openEscalations,
    lastSyncAt: lastSync?.syncedAt,
    lastPipelineAt: schedulerStatus.lastRunAt,
    pipelineStatus
  };
}
