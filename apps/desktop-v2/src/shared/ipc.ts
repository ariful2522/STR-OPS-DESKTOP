import type {
  AppSettings,
  AppSettingsInput,
  DailyReport,
  DashboardFilters,
  EscalationEvaluateInput,
  EscalationListFilters,
  EscalationRecord,
  EscalationUpdateInput,
  MonthlyReport,
  Period,
  ReportGenerateInput,
  WeeklyReport
} from "./schemas";

export type ApiResult<T> =
  | { ok: true; data: T; meta: { requestId: string } }
  | { ok: false; error: { code: string; message: string; retryable: boolean }; meta: { requestId: string } };

export type AppSettingsView = AppSettings & {
  hasOpenAiKey: boolean;
  hostawayTokenStatuses: Record<string, boolean>;
};

export type ConnectionTestResult = {
  service: string;
  status: "ok" | "failed" | "skipped";
  hint?: string;
  latencyMs?: number;
};

export type SchedulerStatus = {
  enabled: boolean;
  nextRunAt?: string;
  lastRunAt?: string;
  lastRunStatus?: "success" | "failed" | "running";
  currentlyRunning: boolean;
};

export type PipelineRunResult = {
  date: string;
  status: "success" | "failed" | "partial";
  steps: Array<{ step: string; status: "success" | "failed" | "skipped"; detail?: string }>;
  durationMs: number;
};

export type DashboardOverview = {
  period: Period;
  // Revenue & occupancy
  totalRevenue: number;
  currency: string;
  occupancyRate: number;
  anr: number;
  checkIns: number;
  checkOuts: number;
  // Guest experience
  responseRate: number;
  avgResponseTimeMinutes: number;
  totalConversations: number;
  // Issues
  totalIssues: number;
  openIssues: number;
  criticalIssues: number;
  // Escalations
  criticalEscalations: number;
  urgentEscalations: number;
  openEscalations: number;
  // Pipeline
  lastSyncAt?: string;
  lastPipelineAt?: string;
  pipelineStatus: "idle" | "running" | "success" | "failed";
};

export type IpcApi = {
  dashboard: {
    getOverview: (filters: DashboardFilters) => Promise<ApiResult<DashboardOverview>>;
  };
  reports: {
    getDaily: (input: { date: string }) => Promise<ApiResult<DailyReport>>;
    getWeekly: (input: { weekStart: string }) => Promise<ApiResult<WeeklyReport>>;
    getMonthly: (input: { year: number; month: number }) => Promise<ApiResult<MonthlyReport>>;
    listDailyHistory: (input?: { limit?: number }) => Promise<ApiResult<DailyReport[]>>;
    listWeeklyHistory: (input?: { limit?: number }) => Promise<ApiResult<WeeklyReport[]>>;
    listMonthlyHistory: (input?: { limit?: number }) => Promise<ApiResult<MonthlyReport[]>>;
    generate: (input: ReportGenerateInput) => Promise<ApiResult<DailyReport | WeeklyReport | MonthlyReport>>;
  };
  escalations: {
    list: (filters?: EscalationListFilters) => Promise<ApiResult<EscalationRecord[]>>;
    update: (input: EscalationUpdateInput) => Promise<ApiResult<EscalationRecord>>;
    evaluate: (input: EscalationEvaluateInput) => Promise<ApiResult<{ created: number }>>;
  };
  settings: {
    get: () => Promise<ApiResult<AppSettingsView>>;
    save: (input: AppSettingsInput) => Promise<ApiResult<AppSettingsView>>;
    testConnections: () => Promise<ApiResult<ConnectionTestResult[]>>;
    getSchedulerStatus: () => Promise<ApiResult<SchedulerStatus>>;
    runPipelineNow: (input?: { date?: string }) => Promise<ApiResult<PipelineRunResult>>;
  };
};
