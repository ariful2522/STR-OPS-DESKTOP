import { ipcMain } from "electron";
import { randomUUID } from "node:crypto";
import {
  EscalationEvaluateInputSchema,
  EscalationListFiltersSchema,
  EscalationUpdateInputSchema
} from "../../../shared/schemas";
import type { ApiResult } from "../../../shared/ipc";
import type { EscalationRecord } from "../../../shared/schemas";
import {
  evaluateEscalationsForDate,
  listEscalations,
  updateEscalation
} from "../../application/escalations/escalations.service";

function ok<T>(data: T): ApiResult<T> {
  return { ok: true, data, meta: { requestId: randomUUID() } };
}
function fail(code: string, message: string, retryable = false): ApiResult<never> {
  return { ok: false, error: { code, message, retryable }, meta: { requestId: randomUUID() } };
}

export function registerEscalationHandlers(): void {
  ipcMain.handle("escalations:evaluate", async (_e, payload: unknown): Promise<ApiResult<{ created: number }>> => {
    const parsed = EscalationEvaluateInputSchema.safeParse(payload);
    if (!parsed.success) return fail("validation_error", "Invalid escalation evaluate input");
    try {
      return ok(await evaluateEscalationsForDate(parsed.data));
    } catch (err) {
      return fail("escalation_evaluate_failed", (err as Error).message, true);
    }
  });

  ipcMain.handle("escalations:list", async (_e, payload: unknown): Promise<ApiResult<EscalationRecord[]>> => {
    const parsed = EscalationListFiltersSchema.safeParse(payload ?? {});
    if (!parsed.success) return fail("validation_error", "Invalid escalation filters");
    try {
      return ok(await listEscalations(parsed.data));
    } catch (err) {
      return fail("escalation_list_failed", (err as Error).message, true);
    }
  });

  ipcMain.handle("escalations:update", async (_e, payload: unknown): Promise<ApiResult<EscalationRecord>> => {
    const parsed = EscalationUpdateInputSchema.safeParse(payload);
    if (!parsed.success) return fail("validation_error", "Invalid escalation update input");
    try {
      return ok(await updateEscalation(parsed.data));
    } catch (err) {
      return fail("escalation_update_failed", (err as Error).message, true);
    }
  });
}
