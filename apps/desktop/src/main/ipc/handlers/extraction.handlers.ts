import { ipcMain } from "electron";
import {
  ExtractionRunInputSchema,
  type ApiResult,
  type ExtractedEvent,
  type ExtractionRunRecord
} from "@str-ops/shared-contracts";
import { randomUUID } from "node:crypto";
import { listExtractedEvents, listExtractionRuns, runExtraction } from "../../application/extraction/extraction.service";

function ok<T>(data: T): ApiResult<T> {
  return { ok: true, data, meta: { requestId: randomUUID() } };
}

function fail(code: string, message: string, retryable = false): ApiResult<never> {
  return { ok: false, error: { code, message, retryable }, meta: { requestId: randomUUID() } };
}

export function registerExtractionHandlers(): void {
  ipcMain.handle("extraction:run", async (_event, payload: unknown): Promise<ApiResult<ExtractionRunRecord>> => {
    const parsed = ExtractionRunInputSchema.safeParse(payload);
    if (!parsed.success) {
      return fail("validation_error", "Invalid extraction input");
    }

    try {
      return ok(await runExtraction(parsed.data));
    } catch (error) {
      return fail("extraction_run_failed", (error as Error).message, true);
    }
  });

  ipcMain.handle("extraction:listRuns", async (_event, date?: string): Promise<ApiResult<ExtractionRunRecord[]>> => {
    try {
      return ok(await listExtractionRuns(date));
    } catch (error) {
      return fail("extraction_runs_fetch_failed", (error as Error).message, true);
    }
  });

  ipcMain.handle("extraction:listEvents", async (_event, date?: string): Promise<ApiResult<ExtractedEvent[]>> => {
    try {
      return ok(await listExtractedEvents(date));
    } catch (error) {
      return fail("extraction_events_fetch_failed", (error as Error).message, true);
    }
  });
}
