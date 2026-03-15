import { ipcMain } from "electron";
import {
  HostawaySyncInputSchema,
  HostawaySyncListFiltersSchema,
  type ApiResult,
  type HostawaySyncLog
} from "@str-ops/shared-contracts";
import { randomUUID } from "node:crypto";
import { listHostawaySyncLogs, runHostawaySync } from "../../application/hostaway/hostaway-sync.service";

function ok<T>(data: T): ApiResult<T> {
  return { ok: true, data, meta: { requestId: randomUUID() } };
}

function fail(code: string, message: string, retryable = false): ApiResult<never> {
  return { ok: false, error: { code, message, retryable }, meta: { requestId: randomUUID() } };
}

export function registerHostawayHandlers(): void {
  ipcMain.handle("hostaway:runSync", async (_event, payload: unknown): Promise<ApiResult<{ logs: HostawaySyncLog[] }>> => {
    const parsed = HostawaySyncInputSchema.safeParse(payload);
    if (!parsed.success) {
      return fail("validation_error", "Invalid hostaway sync input");
    }

    try {
      return ok(await runHostawaySync(parsed.data));
    } catch (error) {
      return fail("hostaway_sync_failed", (error as Error).message, true);
    }
  });

  ipcMain.handle("hostaway:listSyncLogs", async (_event, payload: unknown): Promise<ApiResult<HostawaySyncLog[]>> => {
    const parsed = HostawaySyncListFiltersSchema.safeParse(payload ?? {});
    if (!parsed.success) {
      return fail("validation_error", "Invalid hostaway log filters");
    }

    try {
      return ok(await listHostawaySyncLogs(parsed.data));
    } catch (error) {
      return fail("hostaway_logs_failed", (error as Error).message, true);
    }
  });
}
