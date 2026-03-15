import { ipcMain } from "electron";
import { randomUUID } from "node:crypto";
import { ReportGenerateInputSchema } from "../../../shared/schemas";
import type { ApiResult } from "../../../shared/ipc";
import type { DailyReport, WeeklyReport, MonthlyReport } from "../../../shared/schemas";
import {
  generateReport,
  getDailyReport,
  getMonthlyReport,
  getWeeklyReport,
  listDailyReports,
  listMonthlyReports,
  listWeeklyReports
} from "../../application/reports/report.service";

function ok<T>(data: T): ApiResult<T> {
  return { ok: true, data, meta: { requestId: randomUUID() } };
}
function fail(code: string, message: string, retryable = false): ApiResult<never> {
  return { ok: false, error: { code, message, retryable }, meta: { requestId: randomUUID() } };
}

export function registerReportHandlers(): void {
  ipcMain.handle("reports:generate", async (_e, payload: unknown): Promise<ApiResult<DailyReport | WeeklyReport | MonthlyReport>> => {
    const parsed = ReportGenerateInputSchema.safeParse(payload);
    if (!parsed.success) return fail("validation_error", "Invalid report generate input");
    try {
      return ok(await generateReport(parsed.data));
    } catch (err) {
      return fail("report_generate_failed", (err as Error).message, true);
    }
  });

  ipcMain.handle("reports:getDaily", async (_e, payload: unknown): Promise<ApiResult<DailyReport | null>> => {
    const { date } = (payload ?? {}) as { date?: string };
    if (!date) return fail("validation_error", "date is required");
    try {
      return ok(await getDailyReport(date));
    } catch (err) {
      return fail("report_get_failed", (err as Error).message, true);
    }
  });

  ipcMain.handle("reports:getWeekly", async (_e, payload: unknown): Promise<ApiResult<WeeklyReport | null>> => {
    const { weekStart } = (payload ?? {}) as { weekStart?: string };
    if (!weekStart) return fail("validation_error", "weekStart is required");
    try {
      return ok(await getWeeklyReport(weekStart));
    } catch (err) {
      return fail("report_get_failed", (err as Error).message, true);
    }
  });

  ipcMain.handle("reports:getMonthly", async (_e, payload: unknown): Promise<ApiResult<MonthlyReport | null>> => {
    const { year, month } = (payload ?? {}) as { year?: number; month?: number };
    if (!year || !month) return fail("validation_error", "year and month are required");
    try {
      return ok(await getMonthlyReport(year, month));
    } catch (err) {
      return fail("report_get_failed", (err as Error).message, true);
    }
  });

  ipcMain.handle("reports:listDailyHistory", async (_e, payload: unknown): Promise<ApiResult<DailyReport[]>> => {
    const { limit } = (payload ?? {}) as { limit?: number };
    try {
      return ok(await listDailyReports(limit ?? 30));
    } catch (err) {
      return fail("report_list_failed", (err as Error).message, true);
    }
  });

  ipcMain.handle("reports:listWeeklyHistory", async (_e, payload: unknown): Promise<ApiResult<WeeklyReport[]>> => {
    const { limit } = (payload ?? {}) as { limit?: number };
    try {
      return ok(await listWeeklyReports(limit ?? 12));
    } catch (err) {
      return fail("report_list_failed", (err as Error).message, true);
    }
  });

  ipcMain.handle("reports:listMonthlyHistory", async (_e, payload: unknown): Promise<ApiResult<MonthlyReport[]>> => {
    const { limit } = (payload ?? {}) as { limit?: number };
    try {
      return ok(await listMonthlyReports(limit ?? 12));
    } catch (err) {
      return fail("report_list_failed", (err as Error).message, true);
    }
  });
}
