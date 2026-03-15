import { z } from "zod";

export const SeveritySchema = z.enum(["low", "medium", "high", "critical"]);
export const StatusSchema = z.enum(["open", "resolved", "scheduled", "pending"]);

export const DashboardFiltersSchema = z.object({
  date: z.string(),
  clientId: z.string().uuid().optional(),
  hostawayAccountId: z.string().uuid().optional(),
  propertyId: z.string().uuid().optional()
});

export const ConversationIntakeSchema = z.object({
  clientId: z.string().uuid(),
  hostawayAccountId: z.string().uuid().optional(),
  propertyId: z.string().uuid().optional(),
  sourceType: z.enum([
    "guest_message",
    "internal_ops_chat",
    "maintenance_note",
    "cleaner_update",
    "manual_note",
    "imported_transcript"
  ]),
  conversationDate: z.string(),
  sourceReference: z.string().optional(),
  rawText: z.string().min(1)
});

export const ConversationListFiltersSchema = z.object({
  date: z.string().optional(),
  clientId: z.string().uuid().optional(),
  hostawayAccountId: z.string().uuid().optional(),
  propertyId: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(500).default(100)
});

export const ConversationImportItemSchema = z.object({
  rawText: z.string().min(1),
  conversationDate: z.string().optional(),
  sourceReference: z.string().optional()
});

export const ConversationBatchImportSchema = z.object({
  clientId: z.string().uuid(),
  hostawayAccountId: z.string().uuid().optional(),
  propertyId: z.string().uuid().optional(),
  sourceType: z.enum([
    "guest_message",
    "internal_ops_chat",
    "maintenance_note",
    "cleaner_update",
    "manual_note",
    "imported_transcript"
  ]),
  defaultConversationDate: z.string(),
  importedFilename: z.string().optional(),
  items: z.array(ConversationImportItemSchema).min(1)
});

export const ConversationHostawayIngestInputSchema = z.object({
  date: z.string(),
  hostawayAccountId: z.string().uuid().optional(),
  maxPages: z.number().int().min(1).max(100).optional()
});

export const ConversationHostawayIngestResultSchema = z.object({
  date: z.string(),
  accountsProcessed: z.number().int(),
  fetched: z.number().int(),
  inserted: z.number().int(),
  skipped: z.number().int(),
  warnings: z.array(z.string()).optional(),
  endpointDiagnostics: z
    .array(
      z.object({
        accountId: z.string().uuid(),
        endpoint: z.string(),
        status: z.enum(["ok", "http_error", "fetch_error"]),
        fetchedRows: z.number().int(),
        parsedRows: z.number().int(),
        matchedDateRows: z.number().int(),
        rejectedMissingId: z.number().int(),
        rejectedMissingDate: z.number().int(),
        rejectedMissingContent: z.number().int(),
        httpStatus: z.number().int().optional(),
        message: z.string().optional(),
        sampleDateLikeKeys: z.array(z.string()).optional(),
        sampleContentLikeKeys: z.array(z.string()).optional()
      })
    )
    .optional()
});

export const ConversationRecordSchema = z.object({
  id: z.string().uuid(),
  clientId: z.string().uuid(),
  hostawayAccountId: z.string().uuid().optional(),
  propertyId: z.string().uuid().optional(),
  sourceType: z.enum([
    "guest_message",
    "internal_ops_chat",
    "maintenance_note",
    "cleaner_update",
    "manual_note",
    "imported_transcript"
  ]),
  conversationDate: z.string(),
  sourceReference: z.string().optional(),
  importedFilename: z.string().optional(),
  rawText: z.string(),
  createdAt: z.string()
});

export const ExtractionRunInputSchema = z.object({
  date: z.string(),
  clientId: z.string().uuid().optional(),
  hostawayAccountId: z.string().uuid().optional(),
  propertyId: z.string().uuid().optional(),
  maxConversations: z.number().int().min(1).max(500).default(200)
});

export const ExtractedEventSchema = z.object({
  id: z.string().uuid(),
  rawConversationId: z.string().uuid().optional(),
  eventDate: z.string(),
  category: z.string(),
  subcategory: z.string().optional(),
  severity: SeveritySchema,
  status: StatusSchema,
  escalationFlag: z.boolean(),
  refundRisk: z.boolean(),
  reviewRisk: z.boolean(),
  guestSentiment: z.enum(["calm", "unhappy", "frustrated", "angry", "unknown"]),
  shortSummary: z.string(),
  detailedSummary: z.string().optional(),
  sourceSnippets: z.array(z.string()),
  confidence: z.number().min(0).max(1),
  createdAt: z.string()
});

export const ExtractionRunRecordSchema = z.object({
  id: z.string().uuid(),
  runDate: z.string(),
  status: z.enum(["queued", "running", "completed", "failed"]),
  inputConversationCount: z.number().int(),
  extractedEventCount: z.number().int(),
  errorMessage: z.string().optional(),
  createdAt: z.string(),
  finishedAt: z.string().optional()
});

export const HostawaySyncInputSchema = z.object({
  syncType: z.enum(["full", "reservations", "reviews", "properties"]),
  syncDate: z.string(),
  hostawayAccountId: z.string().uuid().optional(),
  force: z.boolean().optional()
});

export const HostawaySyncLogSchema = z.object({
  id: z.string().uuid(),
  hostawayAccountId: z.string().uuid().optional(),
  hostawayAccountName: z.string(),
  syncType: z.enum(["full", "reservations", "reviews", "properties"]),
  syncDate: z.string(),
  status: z.enum(["queued", "running", "success", "partial_success", "failed"]),
  recordsFetched: z.number().int(),
  recordsUpserted: z.number().int(),
  recordsFailed: z.number().int(),
  message: z.string().optional(),
  metadata: z
    .object({
      hostawayAccountName: z.string().optional(),
      duplicateSkipped: z.boolean().optional(),
      skipReason: z.string().optional(),
      forceRun: z.boolean().optional(),
      retryAttempts: z.number().int().min(1).optional(),
      executionId: z.string().uuid().optional(),
      executionKey: z.string().optional()
    })
    .optional(),
  createdAt: z.string(),
  finishedAt: z.string().optional()
});

export const HostawaySyncListFiltersSchema = z.object({
  syncDate: z.string().optional(),
  limit: z.number().int().min(1).max(200).default(50)
});

export const OperationLogInputSchema = z.object({
  logDate: z.string(),
  clientId: z.string().uuid(),
  hostawayAccountId: z.string().uuid().optional(),
  propertyId: z.string().uuid().optional(),
  category: z.string(),
  subcategory: z.string().optional(),
  severity: SeveritySchema,
  status: StatusSchema,
  escalationFlag: z.boolean().default(false),
  shortNote: z.string().min(1),
  fullNote: z.string().optional(),
  sourceType: z.enum([
    "guest_message",
    "internal_ops_chat",
    "maintenance_note",
    "cleaner_update",
    "manual_note",
    "imported_transcript"
  ]),
  sourceReference: z.string().optional(),
  authorUser: z.string().min(1)
});

export const OperationLogRecordSchema = z.object({
  id: z.string().uuid(),
  logDate: z.string(),
  clientId: z.string().uuid(),
  hostawayAccountId: z.string().uuid().optional(),
  propertyId: z.string().uuid().optional(),
  category: z.string(),
  subcategory: z.string().optional(),
  severity: SeveritySchema,
  status: StatusSchema,
  escalationFlag: z.boolean(),
  shortNote: z.string(),
  fullNote: z.string().optional(),
  sourceType: z.enum([
    "guest_message",
    "internal_ops_chat",
    "maintenance_note",
    "cleaner_update",
    "manual_note",
    "imported_transcript"
  ]),
  sourceReference: z.string().optional(),
  authorUser: z.string(),
  createdAt: z.string(),
  updatedAt: z.string()
});

export const OperationLogListFiltersSchema = z.object({
  date: z.string().optional(),
  clientId: z.string().uuid().optional(),
  hostawayAccountId: z.string().uuid().optional(),
  propertyId: z.string().uuid().optional(),
  category: z.string().optional(),
  severity: SeveritySchema.optional(),
  status: StatusSchema.optional(),
  escalationFlag: z.boolean().optional(),
  limit: z.number().int().min(1).max(500).default(100)
});

export const OperationLogUpdateInputSchema = z.object({
  id: z.string().uuid(),
  status: StatusSchema.optional(),
  severity: SeveritySchema.optional(),
  escalationFlag: z.boolean().optional(),
  shortNote: z.string().min(1).optional(),
  fullNote: z.string().optional()
});

export const DailySummaryGenerateInputSchema = z.object({
  date: z.string(),
  clientId: z.string().uuid().optional(),
  hostawayAccountId: z.string().uuid().optional(),
  propertyId: z.string().uuid().optional(),
  timezone: z.string().default("Europe/London"),
  includeExecutiveSummary: z.boolean().default(true)
});

export const DailySummaryRecordSchema = z.object({
  id: z.string().uuid(),
  summaryDate: z.string(),
  timezone: z.string(),
  clientId: z.string().uuid().optional(),
  hostawayAccountId: z.string().uuid().optional(),
  propertyId: z.string().uuid().optional(),
  occupancyPercent: z.number(),
  anr: z.number(),
  checkinsCount: z.number().int(),
  checkoutsCount: z.number().int(),
  generatedSummaryText: z.string(),
  editedSummaryText: z.string().optional(),
  generationStatus: z.enum(["draft", "generated", "reviewed", "finalized", "failed"]),
  reviewedFlag: z.boolean(),
  exportedFlag: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string()
});

export const DailySummaryHistoryFiltersSchema = z.object({
  date: z.string().optional(),
  clientId: z.string().uuid().optional(),
  hostawayAccountId: z.string().uuid().optional(),
  propertyId: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(200).default(60)
});

export const DailySummaryUpdateInputSchema = z.object({
  id: z.string().uuid(),
  editedSummaryText: z.string().min(1),
  reviewedFlag: z.boolean().optional(),
  generationStatus: z.enum(["draft", "generated", "reviewed", "finalized", "failed"]).optional()
});

export const DailySummaryExportInputSchema = z.object({
  id: z.string().uuid(),
  format: z.enum(["text", "email", "pdf-ready"])
});

export const DailySummaryExportResultSchema = z.object({
  format: z.enum(["text", "email", "pdf-ready"]),
  content: z.string()
});

export const DailySummaryExportFileResultSchema = z.object({
  format: z.enum(["text", "email", "pdf-ready"]),
  filePath: z.string()
});

export const EscalationEvaluateInputSchema = z.object({
  date: z.string(),
  clientId: z.string().uuid().optional(),
  hostawayAccountId: z.string().uuid().optional(),
  propertyId: z.string().uuid().optional()
});

export const EscalationRecordSchema = z.object({
  id: z.string().uuid(),
  escalationDate: z.string(),
  clientId: z.string().uuid().optional(),
  hostawayAccountId: z.string().uuid().optional(),
  propertyId: z.string().uuid().optional(),
  reason: z.string(),
  priority: z.enum(["normal", "urgent", "critical"]),
  status: StatusSchema,
  notes: z.string().optional(),
  sourceType: z.enum(["extracted_event", "operations_log"]),
  sourceId: z.string().uuid().optional(),
  detectedAt: z.string(),
  resolvedAt: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string()
});

export const EscalationListFiltersSchema = z.object({
  date: z.string().optional(),
  status: StatusSchema.optional(),
  limit: z.number().int().min(1).max(300).default(100)
});

export const EscalationUpdateInputSchema = z.object({
  id: z.string().uuid(),
  status: StatusSchema,
  notes: z.string().optional()
});

export const HostawayAccountSettingsSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  apiBaseUrl: z.string().url(),
  token: z.string().optional(),
  active: z.boolean().default(true)
});

export const AppSettingsSchema = z.object({
  openaiApiKey: z.string().optional(),
  neonDatabaseUrl: z.preprocess(
    (value) => (typeof value === "string" && value.trim().length === 0 ? undefined : value),
    z.string().url().optional()
  ),
  schedulerEnabled: z.boolean().default(true),
  defaultTimezone: z.string().min(1),
  reportSendTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/),
  recipients: z.array(z.string().email()),
  summaryPreferences: z.object({
    includeReviews: z.boolean(),
    includeEscalationsOnlyWhenOpen: z.boolean()
  }),
  escalationPreferences: z.object({
    autoEscalateAccessIssues: z.boolean(),
    autoEscalateRefundRisk: z.boolean()
  }),
  hostawayAccounts: z.array(HostawayAccountSettingsSchema)
});

export const AppSettingsInputSchema = AppSettingsSchema;

export const AppSettingsViewSchema = AppSettingsSchema.extend({
  openaiApiKey: z.undefined(),
  openaiApiKeyMasked: z.string().optional(),
  hostawayAccounts: z.array(
    HostawayAccountSettingsSchema.extend({
      token: z.undefined(),
      tokenMasked: z.string().optional()
    })
  )
});

export const SchedulerStatusSchema = z.object({
  enabled: z.boolean(),
  inFlight: z.boolean(),
  timezone: z.string(),
  reportSendTime: z.string(),
  nextRunAtLocal: z.string().optional(),
  lastRunAt: z.string().optional(),
  lastRunStatus: z.enum(["success", "failed"]).optional(),
  lastRunMessage: z.string().optional()
});

export const SchedulerRunNowResultSchema = z.object({
  runDate: z.string(),
  status: z.enum(["success", "failed"]),
  message: z.string().optional()
});

export type DashboardFilters = z.infer<typeof DashboardFiltersSchema>;
export type ConversationIntakeInput = z.infer<typeof ConversationIntakeSchema>;
export type ConversationListFilters = z.infer<typeof ConversationListFiltersSchema>;
export type ConversationBatchImportInput = z.infer<typeof ConversationBatchImportSchema>;
export type ConversationRecord = z.infer<typeof ConversationRecordSchema>;
export type ConversationHostawayIngestInput = z.infer<typeof ConversationHostawayIngestInputSchema>;
export type ConversationHostawayIngestResult = z.infer<typeof ConversationHostawayIngestResultSchema>;
export type ExtractionRunInput = z.infer<typeof ExtractionRunInputSchema>;
export type ExtractedEvent = z.infer<typeof ExtractedEventSchema>;
export type ExtractionRunRecord = z.infer<typeof ExtractionRunRecordSchema>;
export type HostawaySyncInput = z.infer<typeof HostawaySyncInputSchema>;
export type HostawaySyncLog = z.infer<typeof HostawaySyncLogSchema>;
export type HostawaySyncListFilters = z.infer<typeof HostawaySyncListFiltersSchema>;
export type OperationLogInput = z.infer<typeof OperationLogInputSchema>;
export type OperationLogRecord = z.infer<typeof OperationLogRecordSchema>;
export type OperationLogListFilters = z.infer<typeof OperationLogListFiltersSchema>;
export type OperationLogUpdateInput = z.infer<typeof OperationLogUpdateInputSchema>;
export type DailySummaryGenerateInput = z.infer<typeof DailySummaryGenerateInputSchema>;
export type DailySummaryRecord = z.infer<typeof DailySummaryRecordSchema>;
export type DailySummaryHistoryFilters = z.infer<typeof DailySummaryHistoryFiltersSchema>;
export type DailySummaryUpdateInput = z.infer<typeof DailySummaryUpdateInputSchema>;
export type DailySummaryExportInput = z.infer<typeof DailySummaryExportInputSchema>;
export type DailySummaryExportResult = z.infer<typeof DailySummaryExportResultSchema>;
export type DailySummaryExportFileResult = z.infer<typeof DailySummaryExportFileResultSchema>;
export type EscalationEvaluateInput = z.infer<typeof EscalationEvaluateInputSchema>;
export type EscalationRecord = z.infer<typeof EscalationRecordSchema>;
export type EscalationListFilters = z.infer<typeof EscalationListFiltersSchema>;
export type EscalationUpdateInput = z.infer<typeof EscalationUpdateInputSchema>;
export type AppSettingsInput = z.infer<typeof AppSettingsInputSchema>;
export type AppSettingsView = z.infer<typeof AppSettingsViewSchema>;
export type SchedulerStatus = z.infer<typeof SchedulerStatusSchema>;
export type SchedulerRunNowResult = z.infer<typeof SchedulerRunNowResultSchema>;
