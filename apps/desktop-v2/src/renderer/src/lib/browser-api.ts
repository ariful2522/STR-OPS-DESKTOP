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
import type {
  ApiResult,
  AppSettingsView,
  ConnectionTestResult,
  DashboardOverview,
  IpcApi,
  PipelineRunResult,
  SchedulerStatus
} from "@shared/ipc";

type BrowserState = {
  settings: AppSettingsView;
  schedulerStatus: SchedulerStatus;
  dailyReports: DailyReport[];
  weeklyReports: WeeklyReport[];
  monthlyReports: MonthlyReport[];
  escalations: EscalationRecord[];
  lastSyncAt: string;
};

const STORAGE_KEY = "str-ops-desktop-v2-web-state";
const DEFAULT_CURRENCY = "GBP";

function requestId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `req-${Math.random().toString(36).slice(2)}`;
}

function ok<T>(data: T): ApiResult<T> {
  return { ok: true, data, meta: { requestId: requestId() } };
}

function hash(value: string) {
  let total = 0;
  for (let index = 0; index < value.length; index += 1) {
    total = (total * 31 + value.charCodeAt(index)) % 1_000_003;
  }
  return total;
}

function isoDate(offsetDays = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

function monthLabel(year: number, month: number) {
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  });
}

function mondayFor(dateText: string) {
  const date = new Date(`${dateText}T00:00:00Z`);
  const day = date.getUTCDay();
  const offset = day === 0 ? -6 : 1 - day;
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function addDays(dateText: string, days: number) {
  const date = new Date(`${dateText}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function buildSummary(scope: string, metrics: string[]) {
  return `${scope} summary: ${metrics.join(", ")}. Web deployment is running with browser-local demo data; connect a secure backend to replace this mode with live Hostaway and OpenAI operations.`;
}

function buildDailyReport(date: string): DailyReport {
  const seed = hash(`daily-${date}`);
  const occupancyRate = 62 + (seed % 28);
  const checkIns = 3 + (seed % 9);
  const checkOuts = 2 + ((seed >> 2) % 8);
  const totalRevenue = 1800 + (seed % 2400);
  const anr = Math.round(totalRevenue / Math.max(checkIns + checkOuts, 4));
  const totalConversations = 18 + (seed % 26);
  const responseRate = 81 + ((seed >> 4) % 17);
  const avgResponseTimeMinutes = 7 + ((seed >> 6) % 19);
  const issuesByCategory = {
    cleaning: 1 + (seed % 3),
    maintenance: 1 + ((seed >> 2) % 3),
    check_in: seed % 2,
    guest_support: 1 + ((seed >> 5) % 2)
  };
  const totalIssues = Object.values(issuesByCategory).reduce((sum, count) => sum + count, 0);
  const criticalIssues = seed % 2;
  const openIssues = Math.max(totalIssues - 1, criticalIssues);
  const totalEscalations = 1 + (seed % 4);
  const criticalEscalations = seed % 2;
  const urgentEscalations = Math.max(totalEscalations - criticalEscalations - 1, 0);
  const openEscalations = Math.max(totalEscalations - 1, 1);
  const satisfactionScore = 7.4 + ((seed % 22) / 10);

  return {
    id: `daily-${date}`,
    date,
    occupancyRate,
    checkIns,
    checkOuts,
    totalRevenue,
    anr,
    currency: DEFAULT_CURRENCY,
    avgResponseTimeMinutes,
    responseRate,
    totalConversations,
    totalIssues,
    openIssues,
    criticalIssues,
    issuesByCategory,
    totalEscalations,
    criticalEscalations,
    urgentEscalations,
    openEscalations,
    satisfactionScore: Math.round(satisfactionScore * 10) / 10,
    summaryText: buildSummary(`Daily ${date}`, [
      `${occupancyRate}% occupancy`,
      `${totalRevenue} ${DEFAULT_CURRENCY} revenue`,
      `${responseRate}% response rate`,
      `${openEscalations} open escalations`
    ]),
    generatedAt: new Date().toISOString(),
    status: "generated",
    createdAt: new Date().toISOString()
  };
}

function buildWeeklyReport(weekStart: string): WeeklyReport {
  const days = Array.from({ length: 7 }, (_, index) => buildDailyReport(addDays(weekStart, index)));
  const weekEnd = addDays(weekStart, 6);
  const totalRevenue = days.reduce((sum, day) => sum + day.totalRevenue, 0);
  const totalIssues = days.reduce((sum, day) => sum + day.totalIssues, 0);
  const totalEscalations = days.reduce((sum, day) => sum + day.totalEscalations, 0);
  const openEscalations = days.reduce((sum, day) => sum + day.openEscalations, 0);
  const totalConversations = days.reduce((sum, day) => sum + day.totalConversations, 0);
  const avgOccupancyRate = Math.round((days.reduce((sum, day) => sum + day.occupancyRate, 0) / days.length) * 10) / 10;
  const avgDailyRevenue = Math.round(totalRevenue / days.length);
  const avgAnr = Math.round(days.reduce((sum, day) => sum + day.anr, 0) / days.length);
  const avgResponseTimeMinutes = Math.round(days.reduce((sum, day) => sum + day.avgResponseTimeMinutes, 0) / days.length);
  const avgResponseRate = Math.round((days.reduce((sum, day) => sum + day.responseRate, 0) / days.length) * 10) / 10;
  const criticalIssues = days.reduce((sum, day) => sum + day.criticalIssues, 0);
  const openIssues = days.reduce((sum, day) => sum + day.openIssues, 0);
  const categoryCounts = new Map<string, number>();

  for (const day of days) {
    for (const [category, count] of Object.entries(day.issuesByCategory)) {
      categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + count);
    }
  }

  const topIssueCategories = Array.from(categoryCounts.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((left, right) => right.count - left.count)
    .slice(0, 4);

  return {
    id: `weekly-${weekStart}`,
    weekStart,
    weekEnd,
    avgOccupancyRate,
    totalCheckIns: days.reduce((sum, day) => sum + day.checkIns, 0),
    totalCheckOuts: days.reduce((sum, day) => sum + day.checkOuts, 0),
    totalRevenue,
    avgDailyRevenue,
    avgAnr,
    currency: DEFAULT_CURRENCY,
    avgResponseTimeMinutes,
    avgResponseRate,
    totalConversations,
    totalIssues,
    openIssues,
    criticalIssues,
    topIssueCategories,
    totalEscalations,
    openEscalations,
    days: days.map((day) => ({
      date: day.date,
      occupancyRate: day.occupancyRate,
      revenue: day.totalRevenue,
      issues: day.totalIssues,
      escalations: day.totalEscalations,
      checkIns: day.checkIns,
      checkOuts: day.checkOuts
    })),
    summaryText: buildSummary(`Weekly ${weekStart}`, [
      `${avgOccupancyRate}% average occupancy`,
      `${totalRevenue} ${DEFAULT_CURRENCY} revenue`,
      `${avgResponseRate}% average response rate`,
      `${totalIssues} issues tracked`
    ]),
    generatedAt: new Date().toISOString(),
    status: "generated",
    createdAt: new Date().toISOString()
  };
}

function buildMonthlyReport(year: number, month: number): MonthlyReport {
  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const weeks = Array.from({ length: 4 }, (_, index) => buildWeeklyReport(addDays(start, index * 7)));
  const totalRevenue = weeks.reduce((sum, week) => sum + week.totalRevenue, 0);
  const totalIssues = weeks.reduce((sum, week) => sum + week.totalIssues, 0);
  const openIssues = weeks.reduce((sum, week) => sum + week.openIssues, 0);
  const criticalIssues = weeks.reduce((sum, week) => sum + week.criticalIssues, 0);
  const totalEscalations = weeks.reduce((sum, week) => sum + week.totalEscalations, 0);
  const openEscalations = weeks.reduce((sum, week) => sum + week.openEscalations, 0);
  const resolvedEscalations = Math.max(totalEscalations - openEscalations, 0);
  const totalConversations = weeks.reduce((sum, week) => sum + week.totalConversations, 0);
  const avgOccupancyRate = Math.round((weeks.reduce((sum, week) => sum + week.avgOccupancyRate, 0) / weeks.length) * 10) / 10;
  const avgDailyRevenue = Math.round(totalRevenue / 28);
  const avgAnr = Math.round(weeks.reduce((sum, week) => sum + week.avgAnr, 0) / weeks.length);
  const avgResponseTimeMinutes = Math.round(weeks.reduce((sum, week) => sum + week.avgResponseTimeMinutes, 0) / weeks.length);
  const avgResponseRate = Math.round((weeks.reduce((sum, week) => sum + week.avgResponseRate, 0) / weeks.length) * 10) / 10;
  const issuesByCategory = weeks.reduce<Record<string, number>>((accumulator, week) => {
    for (const item of week.topIssueCategories) {
      accumulator[item.category] = (accumulator[item.category] ?? 0) + item.count;
    }
    return accumulator;
  }, {});
  const monthSeed = hash(`monthly-${year}-${month}`);

  return {
    id: `monthly-${year}-${month}`,
    year,
    month,
    monthLabel: monthLabel(year, month),
    avgOccupancyRate,
    totalCheckIns: weeks.reduce((sum, week) => sum + week.totalCheckIns, 0),
    totalCheckOuts: weeks.reduce((sum, week) => sum + week.totalCheckOuts, 0),
    occupiedDays: 16 + (monthSeed % 10),
    totalRevenue,
    avgDailyRevenue,
    avgAnr,
    currency: DEFAULT_CURRENCY,
    avgResponseTimeMinutes,
    avgResponseRate,
    totalConversations,
    satisfactionScore: 7.8 + ((monthSeed % 17) / 10),
    totalIssues,
    openIssues,
    criticalIssues,
    issuesByCategory,
    totalEscalations,
    openEscalations,
    resolvedEscalations,
    revenueChangePercent: -3 + (monthSeed % 14),
    occupancyChangePercent: -2 + ((monthSeed >> 2) % 10),
    issueChangePercent: -4 + ((monthSeed >> 4) % 16),
    weeks: weeks.map((week, index) => ({
      weekLabel: `Week ${index + 1}`,
      revenue: week.totalRevenue,
      occupancyRate: week.avgOccupancyRate,
      issues: week.totalIssues
    })),
    summaryText: buildSummary(monthLabel(year, month), [
      `${avgOccupancyRate}% occupancy`,
      `${totalRevenue} ${DEFAULT_CURRENCY} revenue`,
      `${avgResponseRate}% response rate`,
      `${openEscalations} open escalations`
    ]),
    generatedAt: new Date().toISOString(),
    status: "generated",
    createdAt: new Date().toISOString()
  };
}

function buildEscalationRecord(date: string, slot: number): EscalationRecord {
  const seed = hash(`${date}-${slot}`);
  const priorities: EscalationRecord["priority"][] = ["critical", "urgent", "normal"];
  const summaries = [
    "Guest reported lockbox failure during late check-in.",
    "Noise complaint escalated by neighboring property manager.",
    "Refund risk flagged after missing amenity complaint.",
    "Maintenance follow-up needed before next arrival."
  ] as const;

  return {
    id: `esc-${date}-${slot}`,
    date,
    priority: priorities[seed % priorities.length] ?? "normal",
    sourceType: "extracted_event",
    sourceId: `event-${date}-${slot}`,
    reason: slot % 2 === 0 ? "guest_risk" : "ops_follow_up",
    property: `Property ${1 + (seed % 12)}`,
    summary: summaries[seed % summaries.length] ?? "Operational escalation requires attention.",
    status: slot === 0 ? "open" : slot % 3 === 0 ? "resolved" : "open",
    resolvedAt: slot % 3 === 0 ? new Date().toISOString() : undefined,
    createdAt: new Date().toISOString()
  };
}

function defaultState(): BrowserState {
  const today = isoDate(0);
  const weekStart = mondayFor(today);
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));

  return {
    settings: {
      schedulerEnabled: true,
      reportTime: "18:00",
      openaiModel: "gpt-4o-mini",
      hostawayAccounts: [
        { id: "demo-hostaway", name: "Demo Portfolio", apiBaseUrl: "https://api.hostaway.com", active: true }
      ],
      hasOpenAiKey: false,
      hostawayTokenStatuses: { "demo-hostaway": false }
    },
    schedulerStatus: {
      enabled: true,
      currentlyRunning: false,
      lastRunAt: new Date().toISOString(),
      lastRunStatus: "success",
      nextRunAt: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString()
    },
    dailyReports: Array.from({ length: 10 }, (_, index) => buildDailyReport(isoDate(-index))).sort((left, right) => right.date.localeCompare(left.date)),
    weeklyReports: Array.from({ length: 6 }, (_, index) => buildWeeklyReport(addDays(weekStart, -7 * index))).sort((left, right) => right.weekStart.localeCompare(left.weekStart)),
    monthlyReports: Array.from({ length: 4 }, (_, index) => {
      const date = new Date(Date.UTC(year, month - 1 - index, 1));
      return buildMonthlyReport(date.getUTCFullYear(), date.getUTCMonth() + 1);
    }).sort((left, right) => `${right.year}-${right.month}`.localeCompare(`${left.year}-${left.month}`)),
    escalations: Array.from({ length: 8 }, (_, index) => buildEscalationRecord(isoDate(-(index % 5)), index)).sort((left, right) => right.date.localeCompare(left.date)),
    lastSyncAt: new Date().toISOString()
  };
}

function readState(): BrowserState {
  if (typeof localStorage === "undefined") {
    return defaultState();
  }

  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    const state = defaultState();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return state;
  }

  try {
    return JSON.parse(raw) as BrowserState;
  } catch {
    const state = defaultState();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return state;
  }
}

function writeState(state: BrowserState) {
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }
}

function upsertReport<T extends { id: string }>(records: T[], report: T, sortKey: (record: T) => string) {
  const next = [...records.filter((record) => record.id !== report.id), report];
  next.sort((left, right) => sortKey(right).localeCompare(sortKey(left)));
  return next;
}

function buildDashboardOverview(state: BrowserState, period: DashboardOverview["period"]): DashboardOverview {
  if (period === "week") {
    const report = state.weeklyReports[0] ?? buildWeeklyReport(mondayFor(isoDate(0)));
    return {
      period,
      totalRevenue: report.totalRevenue,
      currency: report.currency,
      occupancyRate: report.avgOccupancyRate,
      anr: report.avgAnr,
      checkIns: report.totalCheckIns,
      checkOuts: report.totalCheckOuts,
      responseRate: report.avgResponseRate,
      avgResponseTimeMinutes: report.avgResponseTimeMinutes,
      totalConversations: report.totalConversations,
      totalIssues: report.totalIssues,
      openIssues: report.openIssues,
      criticalIssues: report.criticalIssues,
      criticalEscalations: state.escalations.filter((item) => item.status === "open" && item.priority === "critical").length,
      urgentEscalations: state.escalations.filter((item) => item.status === "open" && item.priority === "urgent").length,
      openEscalations: state.escalations.filter((item) => item.status === "open").length,
      lastSyncAt: state.lastSyncAt,
      lastPipelineAt: state.schedulerStatus.lastRunAt,
      pipelineStatus: state.schedulerStatus.currentlyRunning
        ? "running"
        : state.schedulerStatus.lastRunStatus ?? "idle"
    };
  }

  if (period === "month") {
    const report = state.monthlyReports[0] ?? buildMonthlyReport(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1);
    return {
      period,
      totalRevenue: report.totalRevenue,
      currency: report.currency,
      occupancyRate: report.avgOccupancyRate,
      anr: report.avgAnr,
      checkIns: report.totalCheckIns,
      checkOuts: report.totalCheckOuts,
      responseRate: report.avgResponseRate,
      avgResponseTimeMinutes: report.avgResponseTimeMinutes,
      totalConversations: report.totalConversations,
      totalIssues: report.totalIssues,
      openIssues: report.openIssues,
      criticalIssues: report.criticalIssues,
      criticalEscalations: state.escalations.filter((item) => item.status === "open" && item.priority === "critical").length,
      urgentEscalations: state.escalations.filter((item) => item.status === "open" && item.priority === "urgent").length,
      openEscalations: state.escalations.filter((item) => item.status === "open").length,
      lastSyncAt: state.lastSyncAt,
      lastPipelineAt: state.schedulerStatus.lastRunAt,
      pipelineStatus: state.schedulerStatus.currentlyRunning
        ? "running"
        : state.schedulerStatus.lastRunStatus ?? "idle"
    };
  }

  const report = state.dailyReports[0] ?? buildDailyReport(isoDate(0));
  return {
    period,
    totalRevenue: report.totalRevenue,
    currency: report.currency,
    occupancyRate: report.occupancyRate,
    anr: report.anr,
    checkIns: report.checkIns,
    checkOuts: report.checkOuts,
    responseRate: report.responseRate,
    avgResponseTimeMinutes: report.avgResponseTimeMinutes,
    totalConversations: report.totalConversations,
    totalIssues: report.totalIssues,
    openIssues: report.openIssues,
    criticalIssues: report.criticalIssues,
    criticalEscalations: report.criticalEscalations,
    urgentEscalations: report.urgentEscalations,
    openEscalations: report.openEscalations,
    lastSyncAt: state.lastSyncAt,
    lastPipelineAt: state.schedulerStatus.lastRunAt,
    pipelineStatus: state.schedulerStatus.currentlyRunning
      ? "running"
      : state.schedulerStatus.lastRunStatus ?? "idle"
  };
}

function saveSettingsToState(state: BrowserState, input: AppSettingsInput) {
  const nextAccounts = (input.hostawayAccounts ?? state.settings.hostawayAccounts).map((account) => ({
    id: account.id,
    name: account.name,
    apiBaseUrl: account.apiBaseUrl,
    active: account.active
  }));

  const nextSettings: AppSettingsView = {
    schedulerEnabled: input.schedulerEnabled ?? state.settings.schedulerEnabled,
    reportTime: input.reportTime ?? state.settings.reportTime,
    openaiModel: input.openaiModel ?? state.settings.openaiModel,
    hostawayAccounts: nextAccounts,
    hasOpenAiKey: input.openaiApiKey !== undefined ? input.openaiApiKey.trim().length > 0 : state.settings.hasOpenAiKey,
    hostawayTokenStatuses: Object.fromEntries(
      (input.hostawayAccounts ?? state.settings.hostawayAccounts).map((account) => [account.id, Boolean("token" in account ? account.token : state.settings.hostawayTokenStatuses[account.id])])
    )
  };

  state.settings = nextSettings;
  state.schedulerStatus.enabled = nextSettings.schedulerEnabled;
}

export function createBrowserApi(): IpcApi {
  return {
    dashboard: {
      getOverview: async (filters) => ok(buildDashboardOverview(readState(), filters.period))
    },
    reports: {
      getDaily: async ({ date }) => {
        const state = readState();
        const report = state.dailyReports.find((item) => item.date === date) ?? buildDailyReport(date);
        state.dailyReports = upsertReport(state.dailyReports, report, (item) => item.date);
        writeState(state);
        return ok(report);
      },
      getWeekly: async ({ weekStart }) => {
        const state = readState();
        const report = state.weeklyReports.find((item) => item.weekStart === weekStart) ?? buildWeeklyReport(weekStart);
        state.weeklyReports = upsertReport(state.weeklyReports, report, (item) => item.weekStart);
        writeState(state);
        return ok(report);
      },
      getMonthly: async ({ year, month }) => {
        const state = readState();
        const report = state.monthlyReports.find((item) => item.year === year && item.month === month) ?? buildMonthlyReport(year, month);
        state.monthlyReports = upsertReport(state.monthlyReports, report, (item) => `${item.year}-${String(item.month).padStart(2, "0")}`);
        writeState(state);
        return ok(report);
      },
      listDailyHistory: async (input) => {
        const state = readState();
        return ok(state.dailyReports.slice(0, input?.limit ?? 20));
      },
      listWeeklyHistory: async (input) => {
        const state = readState();
        return ok(state.weeklyReports.slice(0, input?.limit ?? 20));
      },
      listMonthlyHistory: async (input) => {
        const state = readState();
        return ok(state.monthlyReports.slice(0, input?.limit ?? 20));
      },
      generate: async (input: ReportGenerateInput) => {
        const state = readState();
        if (input.type === "weekly") {
          const report = buildWeeklyReport(input.weekStart ?? mondayFor(isoDate(0)));
          state.weeklyReports = upsertReport(state.weeklyReports, report, (item) => item.weekStart);
          writeState(state);
          return ok(report);
        }
        if (input.type === "monthly") {
          const date = new Date();
          const report = buildMonthlyReport(input.year ?? date.getUTCFullYear(), input.month ?? date.getUTCMonth() + 1);
          state.monthlyReports = upsertReport(state.monthlyReports, report, (item) => `${item.year}-${String(item.month).padStart(2, "0")}`);
          writeState(state);
          return ok(report);
        }
        const report = buildDailyReport(input.date ?? isoDate(0));
        state.dailyReports = upsertReport(state.dailyReports, report, (item) => item.date);
        writeState(state);
        return ok(report);
      }
    },
    escalations: {
      list: async (filters?: EscalationListFilters) => {
        const state = readState();
        const data = state.escalations.filter((item) => {
          if (filters?.date && item.date !== filters.date) return false;
          if (filters?.dateFrom && item.date < filters.dateFrom) return false;
          if (filters?.dateTo && item.date > filters.dateTo) return false;
          if (filters?.status && item.status !== filters.status) return false;
          if (filters?.priority && item.priority !== filters.priority) return false;
          return true;
        });
        return ok(data.slice(0, filters?.limit ?? 100));
      },
      update: async (input: EscalationUpdateInput) => {
        const state = readState();
        const current = state.escalations.find((item) => item.id === input.id);
        if (!current) {
          throw new Error(`Escalation ${input.id} not found`);
        }
        const updated: EscalationRecord = {
          ...current,
          status: input.status,
          note: input.note ?? current.note,
          resolvedAt: input.status === "resolved" ? new Date().toISOString() : current.resolvedAt
        };
        state.escalations = [updated, ...state.escalations.filter((item) => item.id !== input.id)];
        writeState(state);
        return ok(updated);
      },
      evaluate: async (input: EscalationEvaluateInput) => {
        const state = readState();
        const existing = state.escalations.filter((item) => item.date === input.date).length;
        if (existing > 0) {
          return ok({ created: 0 });
        }
        const additions = Array.from({ length: 3 }, (_, index) => buildEscalationRecord(input.date, index));
        state.escalations = [...additions, ...state.escalations];
        writeState(state);
        return ok({ created: additions.length });
      }
    },
    settings: {
      get: async () => ok(readState().settings),
      save: async (input: AppSettingsInput) => {
        const state = readState();
        saveSettingsToState(state, input);
        writeState(state);
        return ok(state.settings);
      },
      testConnections: async () => {
        const state = readState();
        const results: ConnectionTestResult[] = [
          {
            service: "Web Mode",
            status: "ok",
            hint: "Browser-local demo mode is active. Add a server-side API to validate real providers securely."
          },
          {
            service: "OpenAI",
            status: state.settings.hasOpenAiKey ? "skipped" : "skipped",
            hint: state.settings.hasOpenAiKey
              ? "Key presence stored locally, but live OpenAI calls are disabled in pure web mode."
              : "No API key stored in browser mode."
          }
        ];

        for (const account of state.settings.hostawayAccounts) {
          results.push({
            service: `Hostaway / ${account.name}`,
            status: state.settings.hostawayTokenStatuses[account.id] ? "skipped" : "skipped",
            hint: "Static web mode does not call Hostaway directly. Use a backend to proxy secure requests."
          });
        }

        return ok(results);
      },
      getSchedulerStatus: async () => ok(readState().schedulerStatus),
      runPipelineNow: async (input?: { date?: string }) => {
        const state = readState();
        const targetDate = input?.date ?? isoDate(0);
        const startedAt = Date.now();

        state.schedulerStatus = {
          ...state.schedulerStatus,
          currentlyRunning: false,
          enabled: state.settings.schedulerEnabled,
          lastRunAt: new Date().toISOString(),
          lastRunStatus: "success",
          nextRunAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
        };
        state.lastSyncAt = new Date().toISOString();
        state.dailyReports = upsertReport(state.dailyReports, buildDailyReport(targetDate), (item) => item.date);
        state.weeklyReports = upsertReport(state.weeklyReports, buildWeeklyReport(mondayFor(targetDate)), (item) => item.weekStart);
        state.monthlyReports = upsertReport(
          state.monthlyReports,
          buildMonthlyReport(Number(targetDate.slice(0, 4)), Number(targetDate.slice(5, 7))),
          (item) => `${item.year}-${String(item.month).padStart(2, "0")}`
        );
        writeState(state);

        const result: PipelineRunResult = {
          date: targetDate,
          status: "success",
          steps: [
            { step: "web_seed_refresh", status: "success", detail: "Demo data regenerated for browser mode" },
            { step: "report_generation", status: "success", detail: "Daily, weekly, and monthly reports updated" },
            { step: "dashboard_refresh", status: "success", detail: "Dashboard metrics synchronized from local state" }
          ],
          durationMs: Date.now() - startedAt
        };

        return ok(result);
      }
    }
  };
}