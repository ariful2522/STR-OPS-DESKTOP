import { ipcMain } from "electron";
import { DashboardFiltersSchema, type ApiResult, type DashboardOverview } from "@str-ops/shared-contracts";
import { randomUUID } from "node:crypto";
import { getDashboardOverview } from "../../application/dashboard/get-dashboard-overview.use-case";

function ok<T>(data: T): ApiResult<T> {
  return { ok: true, data, meta: { requestId: randomUUID() } };
}

function fail(code: string, message: string, retryable = false): ApiResult<never> {
  return { ok: false, error: { code, message, retryable }, meta: { requestId: randomUUID() } };
}

export function registerDashboardHandlers(): void {
  ipcMain.handle("dashboard:getOverview", async (_event, payload: unknown): Promise<ApiResult<DashboardOverview>> => {
    const parsed = DashboardFiltersSchema.safeParse(payload);
    if (!parsed.success) {
      return fail("validation_error", "Invalid dashboard filters");
    }

    try {
      return ok(await getDashboardOverview(parsed.data));
    } catch (error) {
      return fail("dashboard_fetch_failed", (error as Error).message, true);
    }
  });
}
