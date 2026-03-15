import { ipcMain } from "electron";
import {
  AppSettingsInputSchema,
  type ApiResult,
  type AppSettingsView,
  type ConnectionTestResult,
  type SchedulerRunNowResult,
  type SchedulerStatus
} from "@str-ops/shared-contracts";
import { randomUUID } from "node:crypto";
import {
  getAppSettings,
  getSchedulerStatus,
  runDailyPipelineNow,
  saveAppSettings,
  testConnections
} from "../../application/settings/settings.service";

function ok<T>(data: T): ApiResult<T> {
  return { ok: true, data, meta: { requestId: randomUUID() } };
}

function fail(code: string, message: string, retryable = false): ApiResult<never> {
  return { ok: false, error: { code, message, retryable }, meta: { requestId: randomUUID() } };
}

export function registerSettingsHandlers(): void {
  ipcMain.handle("settings:get", async (): Promise<ApiResult<AppSettingsView>> => {
    try {
      return ok(await getAppSettings());
    } catch (error) {
      return fail("settings_read_failed", (error as Error).message, true);
    }
  });

  ipcMain.handle("settings:save", async (_event, payload: unknown): Promise<ApiResult<AppSettingsView>> => {
    const parsed = AppSettingsInputSchema.safeParse(payload);
    if (!parsed.success) {
      return fail("validation_error", "Invalid settings payload");
    }

    try {
      return ok(await saveAppSettings(parsed.data));
    } catch (error) {
      return fail("settings_save_failed", (error as Error).message, true);
    }
  });

  ipcMain.handle("settings:testConnections", async (): Promise<ApiResult<ConnectionTestResult[]>> => {
    try {
      return ok(await testConnections());
    } catch (error) {
      return fail("settings_test_failed", (error as Error).message, true);
    }
  });

  ipcMain.handle("settings:getSchedulerStatus", async (): Promise<ApiResult<SchedulerStatus>> => {
    try {
      return ok(await getSchedulerStatus());
    } catch (error) {
      return fail("scheduler_status_failed", (error as Error).message, true);
    }
  });

  ipcMain.handle("settings:runDailyPipelineNow", async (): Promise<ApiResult<SchedulerRunNowResult>> => {
    try {
      return ok(await runDailyPipelineNow());
    } catch (error) {
      return fail("scheduler_run_now_failed", (error as Error).message, true);
    }
  });
}
