import { z } from "zod";

// ── Primitives ──────────────────────────────────────────────────────────────
export const SeveritySchema = z.enum(["low", "medium", "high", "critical"]);
export const EventStatusSchema = z.enum(["open", "resolved", "scheduled", "pending"]);
export const EscalationPrioritySchema = z.enum(["normal", "urgent", "critical"]);
export const EscalationStatusSchema = z.enum(["open", "resolved", "dismissed"]);
export const GuestSentimentSchema = z.enum(["calm", "unhappy", "frustrated", "angry", "unknown"]);
export const ReportStatusSchema = z.enum(["draft", "generated"]);
export const PeriodSchema = z.enum(["today", "week", "month"]);

// ── Settings ────────────────────────────────────────────────────────────────
export const HostawayAccountSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  apiBaseUrl: z.string().url(),
  active: z.boolean()
});

export const AppSettingsSchema = z.object({
  schedulerEnabled: z.boolean().default(true),
  reportTime: z.string().regex(/^\d{2}:\d{2}$/).default("18:00"),
  openaiModel: z.string().default("gpt-4o-mini"),
  hostawayAccounts: z.array(HostawayAccountSchema).default([])
});

export const AppSettingsInputSchema = AppSettingsSchema.partial().extend({
  openaiApiKey: z.string().optional(),
  hostawayAccounts: z
    .array(HostawayAccountSchema.extend({ token: z.string().optional() }))
    .optional()
});

// ── Conversations ────────────────────────────────────────────────────────────
export const ConversationRecordSchema = z.object({
  id: z.string(),
  hostawayAccountId: z.string(),
  propertyId: z.string().optional(),
  conversationDate: z.string(),
  rawText: z.string(),
  sourceReference: z.string().optional(),
  firstGuestMessageAt: z.string().optional(),
  firstHostResponseAt: z.string().optional(),
  responseTimeMinutes: z.number().optional(),
  createdAt: z.string()
});

// ── Extracted Events ─────────────────────────────────────────────────────────
export const ExtractedEventSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  date: z.string(),
  property: z.string().optional(),
  category: z.string(),
  subcategory: z.string().optional(),
  severity: SeveritySchema,
  status: EventStatusSchema,
  escalationFlag: z.boolean(),
  refundRisk: z.boolean(),
  reviewRisk: z.boolean(),
  guestSentiment: GuestSentimentSchema,
  shortSummary: z.string(),
  detailedSummary: z.string().optional(),
  confidence: z.number().min(0).max(1),
  createdAt: z.string()
});

// ── Revenue ──────────────────────────────────────────────────────────────────
export const RevenueRecordSchema = z.object({
  id: z.string(),
  date: z.string(),
  hostawayAccountId: z.string(),
  reservationId: z.string(),
  listingId: z.string(),
  listingName: z.string().optional(),
  totalPrice: z.number(),
  currency: z.string().default("GBP"),
  nights: z.number(),
  nightlyRate: z.number(),
  status: z.string(),
  createdAt: z.string()
});

// ── Response Rate ────────────────────────────────────────────────────────────
export const ResponseRateRecordSchema = z.object({
  id: z.string(),
  date: z.string(),
  hostawayAccountId: z.string(),
  totalConversations: z.number(),
  conversationsWithResponse: z.number(),
  avgResponseTimeMinutes: z.number(),
  responseRate: z.number(),
  createdAt: z.string()
});

// ── Daily Metrics ────────────────────────────────────────────────────────────
export const DailyMetricsSchema = z.object({
  id: z.string(),
  date: z.string(),
  hostawayAccountId: z.string(),
  totalListings: z.number(),
  occupiedListings: z.number(),
  occupancyRate: z.number(),
  checkIns: z.number(),
  checkOuts: z.number(),
  revenue: z.number().default(0),
  anr: z.number().default(0),
  currency: z.string().default("GBP"),
  syncedAt: z.string()
});

// ── Escalation ───────────────────────────────────────────────────────────────
export const EscalationRecordSchema = z.object({
  id: z.string(),
  date: z.string(),
  priority: EscalationPrioritySchema,
  sourceType: z.enum(["extracted_event", "ops_log"]),
  sourceId: z.string(),
  reason: z.string(),
  property: z.string().optional(),
  summary: z.string(),
  status: EscalationStatusSchema.default("open"),
  resolvedAt: z.string().optional(),
  note: z.string().optional(),
  createdAt: z.string()
});

// ── Reports ───────────────────────────────────────────────────────────────────
export const DailyReportSchema = z.object({
  id: z.string(),
  date: z.string(),
  occupancyRate: z.number(),
  checkIns: z.number(),
  checkOuts: z.number(),
  totalRevenue: z.number(),
  anr: z.number(),
  currency: z.string().default("GBP"),
  avgResponseTimeMinutes: z.number().default(0),
  responseRate: z.number().default(0),
  totalConversations: z.number().default(0),
  totalIssues: z.number(),
  openIssues: z.number(),
  criticalIssues: z.number(),
  issuesByCategory: z.record(z.string(), z.number()).default({}),
  totalEscalations: z.number(),
  criticalEscalations: z.number(),
  urgentEscalations: z.number(),
  openEscalations: z.number(),
  satisfactionScore: z.number().default(0),
  summaryText: z.string().optional(),
  generatedAt: z.string().optional(),
  status: ReportStatusSchema.default("draft"),
  createdAt: z.string()
});

export const WeeklyReportDaySchema = z.object({
  date: z.string(),
  occupancyRate: z.number(),
  revenue: z.number(),
  issues: z.number(),
  escalations: z.number(),
  checkIns: z.number(),
  checkOuts: z.number()
});

export const WeeklyReportSchema = z.object({
  id: z.string(),
  weekStart: z.string(),
  weekEnd: z.string(),
  avgOccupancyRate: z.number(),
  totalCheckIns: z.number(),
  totalCheckOuts: z.number(),
  totalRevenue: z.number(),
  avgDailyRevenue: z.number(),
  avgAnr: z.number(),
  currency: z.string().default("GBP"),
  avgResponseTimeMinutes: z.number().default(0),
  avgResponseRate: z.number().default(0),
  totalConversations: z.number().default(0),
  totalIssues: z.number(),
  openIssues: z.number(),
  criticalIssues: z.number(),
  topIssueCategories: z.array(z.object({ category: z.string(), count: z.number() })).default([]),
  totalEscalations: z.number(),
  openEscalations: z.number(),
  days: z.array(WeeklyReportDaySchema).default([]),
  summaryText: z.string().optional(),
  generatedAt: z.string().optional(),
  status: ReportStatusSchema.default("draft"),
  createdAt: z.string()
});

export const MonthlyReportSchema = z.object({
  id: z.string(),
  year: z.number(),
  month: z.number(),
  monthLabel: z.string(),
  avgOccupancyRate: z.number(),
  totalCheckIns: z.number(),
  totalCheckOuts: z.number(),
  occupiedDays: z.number(),
  totalRevenue: z.number(),
  avgDailyRevenue: z.number(),
  avgAnr: z.number(),
  currency: z.string().default("GBP"),
  avgResponseTimeMinutes: z.number().default(0),
  avgResponseRate: z.number().default(0),
  totalConversations: z.number().default(0),
  satisfactionScore: z.number().default(0),
  totalIssues: z.number(),
  openIssues: z.number(),
  criticalIssues: z.number(),
  issuesByCategory: z.record(z.string(), z.number()).default({}),
  totalEscalations: z.number(),
  openEscalations: z.number(),
  resolvedEscalations: z.number(),
  revenueChangePercent: z.number().optional(),
  occupancyChangePercent: z.number().optional(),
  issueChangePercent: z.number().optional(),
  weeks: z
    .array(z.object({ weekLabel: z.string(), revenue: z.number(), occupancyRate: z.number(), issues: z.number() }))
    .default([]),
  summaryText: z.string().optional(),
  generatedAt: z.string().optional(),
  status: ReportStatusSchema.default("draft"),
  createdAt: z.string()
});

// ── Dashboard ─────────────────────────────────────────────────────────────────
export const DashboardFiltersSchema = z.object({
  period: PeriodSchema.default("today")
});

// ── IPC Input Schemas ─────────────────────────────────────────────────────────
export const ReportGenerateInputSchema = z.object({
  type: z.enum(["daily", "weekly", "monthly"]),
  date: z.string().optional(),
  weekStart: z.string().optional(),
  year: z.number().optional(),
  month: z.number().optional(),
  withAiSummary: z.boolean().default(false)
});

export const EscalationListFiltersSchema = z.object({
  date: z.string().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  status: EscalationStatusSchema.optional(),
  priority: EscalationPrioritySchema.optional(),
  limit: z.number().max(500).default(100)
});

export const EscalationUpdateInputSchema = z.object({
  id: z.string(),
  status: z.enum(["resolved", "dismissed"]),
  note: z.string().optional()
});

export const EscalationEvaluateInputSchema = z.object({
  date: z.string()
});

export const PipelineRunNowInputSchema = z
  .object({ date: z.string().optional() })
  .default({});

// ── Sync / Pipeline ──────────────────────────────────────────────────────────
export const SyncLogSchema = z.object({
  id: z.string(),
  accountId: z.string(),
  syncDate: z.string(),
  status: z.enum(["success", "failed", "partial"]),
  reservationsFetched: z.number(),
  listingsFetched: z.number(),
  reviewsFetched: z.number(),
  durationMs: z.number(),
  error: z.string().optional(),
  syncedAt: z.string()
});

export const PipelineRunRecordSchema = z.object({
  id: z.string(),
  date: z.string(),
  steps: z.array(
    z.object({
      step: z.string(),
      status: z.enum(["success", "failed", "skipped"]),
      durationMs: z.number(),
      detail: z.string().optional()
    })
  ),
  status: z.enum(["success", "failed", "partial"]),
  startedAt: z.string(),
  completedAt: z.string(),
  totalDurationMs: z.number()
});

// ── TypeScript Types ──────────────────────────────────────────────────────────
export type Severity = z.infer<typeof SeveritySchema>;
export type EventStatus = z.infer<typeof EventStatusSchema>;
export type EscalationPriority = z.infer<typeof EscalationPrioritySchema>;
export type EscalationStatus = z.infer<typeof EscalationStatusSchema>;
export type GuestSentiment = z.infer<typeof GuestSentimentSchema>;
export type ReportStatus = z.infer<typeof ReportStatusSchema>;
export type Period = z.infer<typeof PeriodSchema>;
export type HostawayAccount = z.infer<typeof HostawayAccountSchema>;
export type AppSettings = z.infer<typeof AppSettingsSchema>;
export type AppSettingsInput = z.infer<typeof AppSettingsInputSchema>;
export type ConversationRecord = z.infer<typeof ConversationRecordSchema>;
export type ExtractedEvent = z.infer<typeof ExtractedEventSchema>;
export type RevenueRecord = z.infer<typeof RevenueRecordSchema>;
export type ResponseRateRecord = z.infer<typeof ResponseRateRecordSchema>;
export type DailyMetrics = z.infer<typeof DailyMetricsSchema>;
export type EscalationRecord = z.infer<typeof EscalationRecordSchema>;
export type DailyReport = z.infer<typeof DailyReportSchema>;
export type WeeklyReport = z.infer<typeof WeeklyReportSchema>;
export type MonthlyReport = z.infer<typeof MonthlyReportSchema>;
export type DashboardFilters = z.infer<typeof DashboardFiltersSchema>;
export type ReportGenerateInput = z.infer<typeof ReportGenerateInputSchema>;
export type EscalationListFilters = z.infer<typeof EscalationListFiltersSchema>;
export type EscalationUpdateInput = z.infer<typeof EscalationUpdateInputSchema>;
export type EscalationEvaluateInput = z.infer<typeof EscalationEvaluateInputSchema>;
export type SyncLog = z.infer<typeof SyncLogSchema>;
export type PipelineRunRecord = z.infer<typeof PipelineRunRecordSchema>;
