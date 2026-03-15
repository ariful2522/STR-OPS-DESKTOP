import { ipcMain } from "electron";
import {
  ConversationBatchImportSchema,
  ConversationHostawayIngestInputSchema,
  ConversationIntakeSchema,
  ConversationListFiltersSchema,
  type ApiResult,
  type ConversationRecord
} from "@str-ops/shared-contracts";
import { randomUUID } from "node:crypto";
import {
  createConversation,
  ingestHostawayMessagesForDate,
  importConversationBatch,
  listConversations
} from "../../application/conversations/conversations.service";

function ok<T>(data: T): ApiResult<T> {
  return { ok: true, data, meta: { requestId: randomUUID() } };
}

function fail(code: string, message: string, retryable = false): ApiResult<never> {
  return { ok: false, error: { code, message, retryable }, meta: { requestId: randomUUID() } };
}

export function registerConversationHandlers(): void {
  ipcMain.handle("conversations:create", async (_event, payload: unknown) => {
    const parsed = ConversationIntakeSchema.safeParse(payload);
    if (!parsed.success) {
      return fail("validation_error", "Invalid conversation payload");
    }

    try {
      return ok(await createConversation(parsed.data));
    } catch (error) {
      return fail("conversation_create_failed", (error as Error).message, true);
    }
  });

  ipcMain.handle("conversations:list", async (_event, payload: unknown): Promise<ApiResult<ConversationRecord[]>> => {
    const parsed = ConversationListFiltersSchema.safeParse(payload ?? {});
    if (!parsed.success) {
      return fail("validation_error", "Invalid conversation list filters");
    }

    try {
      return ok(await listConversations(parsed.data));
    } catch (error) {
      return fail("conversation_list_failed", (error as Error).message, true);
    }
  });

  ipcMain.handle("conversations:importBatch", async (_event, payload: unknown) => {
    const parsed = ConversationBatchImportSchema.safeParse(payload);
    if (!parsed.success) {
      return fail("validation_error", "Invalid conversation batch input");
    }

    try {
      return ok(await importConversationBatch(parsed.data));
    } catch (error) {
      return fail("conversation_import_failed", (error as Error).message, true);
    }
  });

  ipcMain.handle("conversations:ingestHostawayMessages", async (_event, payload: unknown) => {
    const parsed = ConversationHostawayIngestInputSchema.safeParse(payload);
    if (!parsed.success) {
      return fail("validation_error", "Invalid hostaway ingest input");
    }

    try {
      return ok(await ingestHostawayMessagesForDate(parsed.data));
    } catch (error) {
      return fail("conversation_ingest_failed", (error as Error).message, true);
    }
  });
}
