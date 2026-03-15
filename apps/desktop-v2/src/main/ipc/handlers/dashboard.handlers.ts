import { ipcMain } from "electron";
import { randomUUID } from "node:crypto";
import { DashboardFiltersSchema } from "../../../shared/schemas";
import type { ApiResult, DashboardOverview } from "../../../shared/ipc";
import { getDashboardOverview } from "../../application/dashboard/get-dashboard.use-case";

function ok<T>(data: T): ApiResult<T> {
  return { ok: true, data, meta: { requestId: randomUUID() } };
}
function fail(code: string, message: string, retryable = false): ApiResult<never> {
  return { ok: false, error: { code, message, retryable }, meta: { requestId: randomUUID() } };
}

export function registerDashboardHandlers(): void {
  ipcMain.handle("dashboard:getOverview", async (_e, payload: unknown): Promise<ApiResult<DashboardOverview>> => {
    const parsed = DashboardFiltersSchema.safeParse(payload ?? {});
    if (!parsed.success) return fail("validation_error", "Invalid dashboard filters");
    try {
      return ok(await getDashboardOverview(parsed.data.period));
    } catch (err) {
      return fail("dashboard_failed", (err as Error).message, true);
    }
  });
}
