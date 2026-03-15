import { ipcMain } from "electron";
import { randomUUID } from "node:crypto";
import { AppSettingsInputSchema, PipelineRunNowInputSchema } from "../../../shared/schemas";
import type { ApiResult, AppSettingsView, ConnectionTestResult, SchedulerStatus, PipelineRunResult } from "../../../shared/ipc";
import {
  getAppSettings,
  saveAppSettings,
  testConnections,
  getSchedulerStatus,
  runDailyPipelineNow
} from "../../application/settings/settings.service";

function ok<T>(data: T): ApiResult<T> {
  return { ok: true, data, meta: { requestId: randomUUID() } };
}
function fail(code: string, message: string, retryable = false): ApiResult<never> {
  return { ok: false, error: { code, message, retryable }, meta: { requestId: randomUUID() } };
}

export function registerSettingsHandlers(): void {
  ipcMain.handle("settings:get", async (): Promise<ApiResult<AppSettingsView>> => {
    try { return ok(await getAppSettings()); }
    catch (err) { return fail("settings_read_failed", (err as Error).message, true); }
  });

  ipcMain.handle("settings:save", async (_e, payload: unknown): Promise<ApiResult<AppSettingsView>> => {
    const parsed = AppSettingsInputSchema.safeParse(payload);
    if (!parsed.success) return fail("validation_error", "Invalid settings payload");
    try { return ok(await saveAppSettings(parsed.data)); }
    catch (err) { return fail("settings_save_failed", (err as Error).message); }
  });

  ipcMain.handle("settings:testConnections", async (): Promise<ApiResult<ConnectionTestResult[]>> => {
    try { return ok(await testConnections()); }
    catch (err) { return fail("settings_test_failed", (err as Error).message, true); }
  });

  ipcMain.handle("settings:getSchedulerStatus", async (): Promise<ApiResult<SchedulerStatus>> => {
    try { return ok(getSchedulerStatus()); }
    catch (err) { return fail("scheduler_status_failed", (err as Error).message); }
  });

  ipcMain.handle("settings:runPipelineNow", async (_e, payload: unknown): Promise<ApiResult<PipelineRunResult>> => {
    const parsed = PipelineRunNowInputSchema.safeParse(payload ?? {});
    const input = parsed.success ? parsed.data : {};
    try { return ok(await runDailyPipelineNow(input)); }
    catch (err) { return fail("pipeline_run_failed", (err as Error).message, true); }
  });
}
