import type { IpcApi, ApiResult, DashboardOverview, AppSettingsView, ConnectionTestResult, SchedulerStatus, PipelineRunResult } from "@shared/ipc";
import type {
  AppSettingsInput,
  DailyReport,
  EscalationEvaluateInput,
  EscalationListFilters,
  EscalationRecord,
  EscalationUpdateInput,
  MonthlyReport,
  ReportGenerateInput,
  WeeklyReport
} from "@shared/schemas";

function withQuery(path: string, params?: Record<string, string | number | undefined>) {
  if (!params) return path;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const suffix = query.toString();
  return suffix ? `${path}?${suffix}` : path;
}

async function request<T>(
  baseUrl: string,
  method: "GET" | "POST" | "PUT" | "PATCH",
  path: string,
  body?: unknown
): Promise<ApiResult<T>> {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });

  const payload = (await response.json()) as ApiResult<T>;
  return payload;
}

export function createHttpApi(baseUrl: string): IpcApi {
  return {
    dashboard: {
      getOverview: (filters): Promise<ApiResult<DashboardOverview>> =>
        request(baseUrl, "GET", withQuery("/api/dashboard", { period: filters.period }))
    },
    reports: {
      getDaily: (input): Promise<ApiResult<DailyReport>> =>
        request(baseUrl, "GET", withQuery("/api/reports/daily", { date: input.date })),
      getWeekly: (input): Promise<ApiResult<WeeklyReport>> =>
        request(baseUrl, "GET", withQuery("/api/reports/weekly", { weekStart: input.weekStart })),
      getMonthly: (input): Promise<ApiResult<MonthlyReport>> =>
        request(baseUrl, "GET", withQuery("/api/reports/monthly", { year: input.year, month: input.month })),
      listDailyHistory: (input): Promise<ApiResult<DailyReport[]>> =>
        request(baseUrl, "GET", withQuery("/api/reports/daily/history", { limit: input?.limit })),
      listWeeklyHistory: (input): Promise<ApiResult<WeeklyReport[]>> =>
        request(baseUrl, "GET", withQuery("/api/reports/weekly/history", { limit: input?.limit })),
      listMonthlyHistory: (input): Promise<ApiResult<MonthlyReport[]>> =>
        request(baseUrl, "GET", withQuery("/api/reports/monthly/history", { limit: input?.limit })),
      generate: (input: ReportGenerateInput): Promise<ApiResult<DailyReport | WeeklyReport | MonthlyReport>> =>
        request(baseUrl, "POST", "/api/reports/generate", input)
    },
    escalations: {
      list: (filters?: EscalationListFilters): Promise<ApiResult<EscalationRecord[]>> =>
        request(
          baseUrl,
          "GET",
          withQuery("/api/escalations", {
            date: filters?.date,
            dateFrom: filters?.dateFrom,
            dateTo: filters?.dateTo,
            status: filters?.status,
            priority: filters?.priority,
            limit: filters?.limit
          })
        ),
      update: (input: EscalationUpdateInput): Promise<ApiResult<EscalationRecord>> =>
        request(baseUrl, "PATCH", `/api/escalations/${input.id}`, input),
      evaluate: (input: EscalationEvaluateInput): Promise<ApiResult<{ created: number }>> =>
        request(baseUrl, "POST", "/api/escalations/evaluate", input)
    },
    settings: {
      get: (): Promise<ApiResult<AppSettingsView>> => request(baseUrl, "GET", "/api/settings"),
      save: (input: AppSettingsInput): Promise<ApiResult<AppSettingsView>> =>
        request(baseUrl, "PUT", "/api/settings", input),
      testConnections: (): Promise<ApiResult<ConnectionTestResult[]>> =>
        request(baseUrl, "GET", "/api/settings/test-connections"),
      getSchedulerStatus: (): Promise<ApiResult<SchedulerStatus>> =>
        request(baseUrl, "GET", "/api/settings/scheduler-status"),
      runPipelineNow: (input?: { date?: string }): Promise<ApiResult<PipelineRunResult>> =>
        request(baseUrl, "POST", "/api/settings/run-pipeline", input ?? {})
    }
  };
}