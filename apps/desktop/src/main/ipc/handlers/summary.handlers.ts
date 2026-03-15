import { ipcMain } from "electron";
import {
  DailySummaryExportInputSchema,
  DailySummaryGenerateInputSchema,
  DailySummaryHistoryFiltersSchema,
  DailySummaryUpdateInputSchema,
  type ApiResult,
  type DailySummaryExportResult,
  type DailySummaryExportFileResult,
  type DailySummaryRecord
} from "@str-ops/shared-contracts";
import { randomUUID } from "node:crypto";
import {
  exportDailySummaryContent,
  exportDailySummaryToFile,
  generateDailySummary,
  listDailySummaryHistory,
  updateDailySummary
} from "../../application/summary/summary.service";
import { runHostawaySync } from "../../application/hostaway/hostaway-sync.service";

function ok<T>(data: T): ApiResult<T> {
  return { ok: true, data, meta: { requestId: randomUUID() } };
}

function fail(code: string, message: string, retryable = false): ApiResult<never> {
  return { ok: false, error: { code, message, retryable }, meta: { requestId: randomUUID() } };
}

export function registerSummaryHandlers(): void {
  ipcMain.handle("summary:generate", async (_event, payload: unknown): Promise<ApiResult<DailySummaryRecord>> => {
    const parsed = DailySummaryGenerateInputSchema.safeParse(payload);
    if (!parsed.success) return fail("validation_error", "Invalid summary generate input");

    try {
      // Force a fresh Hostaway sync for the target date so generated summaries
      // reflect the latest reservation/check-in changes.
      await runHostawaySync({
        syncType: "full",
        syncDate: parsed.data.date,
        hostawayAccountId: parsed.data.hostawayAccountId,
        force: true
      });
      return ok(await generateDailySummary(parsed.data));
    } catch (error) {
      return fail("summary_generate_failed", (error as Error).message, true);
    }
  });

  ipcMain.handle("summary:listHistory", async (_event, payload: unknown): Promise<ApiResult<DailySummaryRecord[]>> => {
    const parsed = DailySummaryHistoryFiltersSchema.safeParse(payload ?? {});
    if (!parsed.success) return fail("validation_error", "Invalid summary history filters");

    try {
      return ok(await listDailySummaryHistory(parsed.data));
    } catch (error) {
      return fail("summary_history_failed", (error as Error).message, true);
    }
  });

  ipcMain.handle("summary:update", async (_event, payload: unknown): Promise<ApiResult<DailySummaryRecord>> => {
    const parsed = DailySummaryUpdateInputSchema.safeParse(payload);
    if (!parsed.success) return fail("validation_error", "Invalid summary update input");

    try {
      return ok(await updateDailySummary(parsed.data));
    } catch (error) {
      return fail("summary_update_failed", (error as Error).message, true);
    }
  });

  ipcMain.handle("summary:exportContent", async (_event, payload: unknown): Promise<ApiResult<DailySummaryExportResult>> => {
    const parsed = DailySummaryExportInputSchema.safeParse(payload);
    if (!parsed.success) return fail("validation_error", "Invalid summary export input");

    try {
      return ok(await exportDailySummaryContent(parsed.data));
    } catch (error) {
      return fail("summary_export_failed", (error as Error).message, true);
    }
  });

  ipcMain.handle("summary:exportToFile", async (_event, payload: unknown): Promise<ApiResult<DailySummaryExportFileResult>> => {
    const parsed = DailySummaryExportInputSchema.safeParse(payload);
    if (!parsed.success) return fail("validation_error", "Invalid summary export input");

    try {
      return ok(await exportDailySummaryToFile(parsed.data));
    } catch (error) {
      return fail("summary_export_file_failed", (error as Error).message, true);
    }
  });
}
