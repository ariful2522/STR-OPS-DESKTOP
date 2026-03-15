import type {
  AppSettingsInput,
  AppSettingsView,
  DailySummaryExportInput,
  DailySummaryExportFileResult,
  DailySummaryExportResult,
  DailySummaryGenerateInput,
  DailySummaryHistoryFilters,
  DailySummaryRecord,
  DailySummaryUpdateInput,
  DashboardFilters,
  EscalationEvaluateInput,
  EscalationListFilters,
  EscalationRecord,
  EscalationUpdateInput,
  SchedulerRunNowResult,
  SchedulerStatus
} from "./schemas";

export type ApiResult<T> =
  | { ok: true; data: T; meta?: { requestId: string } }
  | { ok: false; error: { code: string; message: string; retryable?: boolean }; meta?: { requestId: string } };

export type DashboardOverview = {
  occupancyPercent: number;
  anr: number;
  checkinsCount: number;
  checkoutsCount: number;
  guestIssuesCount: number;
  maintenanceItemsCount: number;
  cleanerIssuesCount: number;
  newReviewsCount: number;
  escalationsCount: number;
  unresolvedCount: number;
  summaryGenerationStatus: string;
  latestSyncStatus: string;
  aiExtractionStatus: string;
};

export type ConnectionTestResult = {
  provider: string;
  ok: boolean;
  message: string;
};

export type IpcApi = {
  dashboard: {
    getOverview: (filters: DashboardFilters) => Promise<ApiResult<DashboardOverview>>;
  };
  summary: {
    generate: (input: DailySummaryGenerateInput) => Promise<ApiResult<DailySummaryRecord>>;
    listHistory: (filters: DailySummaryHistoryFilters) => Promise<ApiResult<DailySummaryRecord[]>>;
    update: (input: DailySummaryUpdateInput) => Promise<ApiResult<DailySummaryRecord>>;
    exportContent: (input: DailySummaryExportInput) => Promise<ApiResult<DailySummaryExportResult>>;
    exportToFile: (input: DailySummaryExportInput) => Promise<ApiResult<DailySummaryExportFileResult>>;
  };
  escalations: {
    evaluate: (input: EscalationEvaluateInput) => Promise<ApiResult<{ created: number }>>;
    list: (filters: EscalationListFilters) => Promise<ApiResult<EscalationRecord[]>>;
    update: (input: EscalationUpdateInput) => Promise<ApiResult<EscalationRecord>>;
  };
  settings: {
    get: () => Promise<ApiResult<AppSettingsView>>;
    save: (input: AppSettingsInput) => Promise<ApiResult<AppSettingsView>>;
    testConnections: () => Promise<ApiResult<ConnectionTestResult[]>>;
    getSchedulerStatus: () => Promise<ApiResult<SchedulerStatus>>;
    runDailyPipelineNow: () => Promise<ApiResult<SchedulerRunNowResult>>;
  };
};
