import type { DashboardFilters, DashboardOverview } from "@str-ops/shared-contracts";
import { readCollection } from "../../infra/db/local-json.store";

type MetricRow = {
  metricDate: string;
  clientId?: string;
  hostawayAccountId?: string;
  propertyId?: string;
  occupancyPercent: number;
  anr: number;
  checkinsCount: number;
  checkoutsCount: number;
};

type EventRow = {
  eventDate: string;
  clientId?: string;
  hostawayAccountId?: string;
  propertyId?: string;
  category: string;
  status: string;
};

type EscalationRow = {
  escalationDate: string;
  clientId?: string;
  hostawayAccountId?: string;
  propertyId?: string;
  status: string;
};

type DailySummaryRow = {
  summaryDate: string;
  generationStatus: DashboardOverview["summaryGenerationStatus"];
  createdAt: string;
};

type SyncLogRow = {
  syncDate: string;
  status: DashboardOverview["latestSyncStatus"];
  createdAt: string;
};

type ExtractionRunRow = {
  runDate: string;
  status: DashboardOverview["aiExtractionStatus"];
  createdAt: string;
};

function toNumber(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") return Number(value);
  return 0;
}

function metricValue(row: Record<string, unknown>, camelKey: string, snakeKey: string): number {
  const camel = row[camelKey];
  if (camel !== undefined && camel !== null) return toNumber(camel);
  const snake = row[snakeKey];
  if (snake !== undefined && snake !== null) return toNumber(snake);
  return 0;
}

export async function getDashboardOverview(filters: DashboardFilters): Promise<DashboardOverview> {
  const [metricAll, eventsAll, escalationsAll, summariesAll, syncLogsAll, extractionRunsAll] = await Promise.all([
    readCollection<MetricRow>("daily_metrics"),
    readCollection<EventRow>("extracted_events"),
    readCollection<EscalationRow>("escalations"),
    readCollection<DailySummaryRow>("daily_summaries"),
    readCollection<SyncLogRow>("sync_logs"),
    readCollection<ExtractionRunRow>("extraction_runs")
  ]);

  const metricRows = metricAll
    .filter((row) => row.metricDate === filters.date)
    .filter((row) => (filters.clientId ? row.clientId === filters.clientId : true))
    .filter((row) => (filters.hostawayAccountId ? row.hostawayAccountId === filters.hostawayAccountId : true))
    .filter((row) => (filters.propertyId ? row.propertyId === filters.propertyId : true));

  const events = eventsAll
    .filter((row) => row.eventDate === filters.date)
    .filter((row) => (filters.clientId ? row.clientId === filters.clientId : true))
    .filter((row) => (filters.hostawayAccountId ? row.hostawayAccountId === filters.hostawayAccountId : true))
    .filter((row) => (filters.propertyId ? row.propertyId === filters.propertyId : true));

  const escalationsCount = escalationsAll
    .filter((row) => row.escalationDate === filters.date)
    .filter((row) => row.status !== "resolved")
    .filter((row) => (filters.clientId ? row.clientId === filters.clientId : true))
    .filter((row) => (filters.hostawayAccountId ? row.hostawayAccountId === filters.hostawayAccountId : true))
    .filter((row) => (filters.propertyId ? row.propertyId === filters.propertyId : true)).length;

  const latestSummary = summariesAll
    .filter((row) => row.summaryDate === filters.date)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];

  const latestSync = syncLogsAll
    .filter((row) => row.syncDate === filters.date)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];

  const latestExtraction = extractionRunsAll
    .filter((row) => row.runDate === filters.date)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];

  const occupancyPercent = metricRows.length
    ? metricRows.reduce((acc: number, row: any) => acc + metricValue(row, "occupancyPercent", "occupancy_percent"), 0) /
      metricRows.length
    : 0;

  const anr = metricRows.length ? metricRows.reduce((acc: number, row: any) => acc + metricValue(row, "anr", "anr"), 0) / metricRows.length : 0;
  const checkinsCount = metricRows.reduce(
    (acc: number, row: any) => acc + metricValue(row, "checkinsCount", "checkins_count"),
    0
  );
  const checkoutsCount = metricRows.reduce(
    (acc: number, row: any) => acc + metricValue(row, "checkoutsCount", "checkouts_count"),
    0
  );

  const guestIssuesCount = events.filter((item: any) => item.category === "guest_issue").length;
  const maintenanceItemsCount = events.filter(
    (item: any) =>
      item.category === "maintenance" || item.category === "hvac_issue" || item.category === "appliance_issue"
  ).length;
  const cleanerIssuesCount = events.filter(
    (item: any) => item.category === "cleaner_issue" || item.category === "housekeeping_issue"
  ).length;
  const newReviewsCount = events.filter((item: any) => item.category === "review").length;
  const unresolvedCount = events.filter((item: any) => item.status !== "resolved").length;

  return {
    occupancyPercent: Number(occupancyPercent.toFixed(2)),
    anr: Number(anr.toFixed(2)),
    checkinsCount,
    checkoutsCount,
    guestIssuesCount,
    maintenanceItemsCount,
    cleanerIssuesCount,
    newReviewsCount,
    escalationsCount,
    unresolvedCount,
    summaryGenerationStatus: latestSummary?.generationStatus ?? "none",
    latestSyncStatus: latestSync?.status ?? "none",
    aiExtractionStatus: latestExtraction?.status ?? "none"
  };
}
