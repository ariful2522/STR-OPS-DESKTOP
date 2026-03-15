import { randomUUID } from "node:crypto";
import { DateTime } from "luxon";
import type {
  ConversationBatchImportInput,
  ConversationIntakeInput,
  ConversationListFilters,
  ConversationRecord
} from "@str-ops/shared-contracts";
import { readCollection, writeCollection } from "../../infra/db/local-json.store";
import { getRuntimeSettings } from "../settings/settings.runtime";

type LocalConversation = ConversationRecord;

type HostawayMessageIngestInput = {
  date: string;
  hostawayAccountId?: string;
  maxPages?: number;
};

type HostawayMessageIngestResult = {
  date: string;
  accountsProcessed: number;
  fetched: number;
  inserted: number;
  skipped: number;
  warnings?: string[];
  endpointDiagnostics?: HostawayEndpointDiagnostic[];
};

type HostawayEndpointDiagnostic = {
  accountId: string;
  endpoint: string;
  status: "ok" | "http_error" | "fetch_error";
  fetchedRows: number;
  parsedRows: number;
  matchedDateRows: number;
  rejectedMissingId: number;
  rejectedMissingDate: number;
  rejectedMissingContent: number;
  httpStatus?: number;
  message?: string;
  sampleDateLikeKeys?: string[];
  sampleContentLikeKeys?: string[];
};

type IngestionRunRecord = {
  id: string;
  date: string;
  createdAt: string;
  accountsProcessed: number;
  fetched: number;
  inserted: number;
  skipped: number;
  warnings: string[];
  endpointDiagnostics: HostawayEndpointDiagnostic[];
};

type HostawayMessageRow = {
  id: string;
  messageDate: string;
  rawText: string;
  propertyId?: string;
  sourceReference: string;
};

type HostawayParseFailureReason = "missing_id" | "missing_date" | "missing_content";

type HostawayParseResult =
  | {
      ok: true;
      row: HostawayMessageRow;
    }
  | {
      ok: false;
      reason: HostawayParseFailureReason;
    };

const LOCAL_FALLBACK_CLIENT_ID = "00000000-0000-0000-0000-000000000000";

function toObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object") return null;
  return value as Record<string, unknown>;
}

function toStringValue(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length ? trimmed : undefined;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return undefined;
}

function pickString(source: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = toStringValue(source[key]);
    if (value) return value;
  }
  return undefined;
}

function toDateOnly(value?: string): string | undefined {
  if (!value || value.length < 10) return undefined;
  return value.slice(0, 10);
}

function parseDateToLocalDate(value: unknown, timezone: string): string | undefined {
  if (value === null || value === undefined) return undefined;

  if (typeof value === "number" && Number.isFinite(value)) {
    const millis = value > 1_000_000_000_000 ? value : value * 1000;
    const dt = DateTime.fromMillis(millis, { zone: "utc" }).setZone(timezone);
    return dt.isValid ? dt.toISODate() ?? undefined : undefined;
  }

  const text = typeof value === "string" ? value.trim() : String(value).trim();
  if (!text) return undefined;

  if (/^\d{10,13}$/.test(text)) {
    const asNum = Number(text);
    if (Number.isFinite(asNum)) {
      const millis = text.length >= 13 ? asNum : asNum * 1000;
      const dt = DateTime.fromMillis(millis, { zone: "utc" }).setZone(timezone);
      return dt.isValid ? dt.toISODate() ?? undefined : undefined;
    }
  }

  const iso = DateTime.fromISO(text, { setZone: true });
  if (iso.isValid) {
    return iso.setZone(timezone).toISODate() ?? undefined;
  }

  const sql = DateTime.fromSQL(text, { zone: timezone });
  if (sql.isValid) {
    return sql.toISODate() ?? undefined;
  }

  const jsDate = new Date(text);
  if (!Number.isNaN(jsDate.getTime())) {
    const dt = DateTime.fromJSDate(jsDate, { zone: "utc" }).setZone(timezone);
    return dt.isValid ? dt.toISODate() ?? undefined : undefined;
  }

  return toDateOnly(text);
}

function normalizeApiBaseUrl(url: string): string {
  return url.endsWith("/") ? url.slice(0, -1) : url;
}

function extractCollection(body: unknown): unknown[] {
  const top = toObject(body);
  if (!top) return [];
  const result = top["result"];
  if (Array.isArray(result)) return result;
  if (result) return [result];
  return [];
}

function extractMessageContent(row: Record<string, unknown>): string | undefined {
  const direct = pickString(row, [
    "message",
    "body",
    "text",
    "content",
    "lastMessage",
    "last_message",
    "subject",
    "snippet",
    "preview"
  ]);
  if (direct) return direct;

  const lastMessageObject =
    toObject(row["lastMessage"]) ?? toObject(row["last_message"]) ?? toObject(row["message"]) ?? toObject(row["latestMessage"]);
  if (lastMessageObject) {
    const nested = pickString(lastMessageObject, ["message", "body", "text", "content", "subject", "snippet", "preview"]);
    if (nested) return nested;
  }

  const messagesValue = row["messages"];
  if (Array.isArray(messagesValue) && messagesValue.length > 0) {
    const candidate = toObject(messagesValue[messagesValue.length - 1]);
    if (candidate) {
      const nested = pickString(candidate, ["message", "body", "text", "content", "subject", "snippet", "preview"]);
      if (nested) return nested;
    }
  }

  const conversationMessagesValue = row["conversationMessages"];
  if (Array.isArray(conversationMessagesValue) && conversationMessagesValue.length > 0) {
    const candidate = toObject(conversationMessagesValue[conversationMessagesValue.length - 1]);
    if (candidate) {
      const nested = pickString(candidate, [
        "message",
        "body",
        "text",
        "content",
        "subject",
        "snippet",
        "preview",
        "messageText",
        "message_text"
      ]);
      if (nested) return nested;
    }
  }

  return undefined;
}

function extractMessageDateCandidates(row: Record<string, unknown>): unknown[] {
  const candidates: unknown[] = [
    row["sentAt"],
    row["sent_at"],
    row["messageSentOn"],
    row["message_sent_on"],
    row["messageReceivedOn"],
    row["message_received_on"],
    row["createdAt"],
    row["created_at"],
    row["updatedAt"],
    row["updated_at"],
    row["messageDate"],
    row["date"],
    row["lastMessageAt"],
    row["last_message_at"],
    row["lastActivityAt"],
    row["last_activity_at"],
    row["checkInDate"],
    row["checkinDate"]
  ];

  const reservationObj = toObject(row["Reservation"]) ?? toObject(row["reservation"]);
  if (reservationObj) {
    candidates.push(
      reservationObj["arrivalDate"],
      reservationObj["departureDate"],
      reservationObj["checkInDate"],
      reservationObj["checkOutDate"],
      reservationObj["updatedAt"],
      reservationObj["createdAt"]
    );
  }

  const nested =
    toObject(row["lastMessage"]) ??
    toObject(row["last_message"]) ??
    toObject(row["message"]) ??
    toObject(row["latestMessage"]);

  if (nested) {
    candidates.push(
      nested["sentAt"],
      nested["sent_at"],
      nested["createdAt"],
      nested["created_at"],
      nested["updatedAt"],
      nested["updated_at"],
      nested["messageDate"],
      nested["date"]
    );
  }

  const messagesValue = row["messages"];
  if (Array.isArray(messagesValue) && messagesValue.length > 0) {
    const last = toObject(messagesValue[messagesValue.length - 1]);
    if (last) {
      candidates.push(
        last["sentAt"],
        last["sent_at"],
        last["createdAt"],
        last["created_at"],
        last["updatedAt"],
        last["updated_at"],
        last["messageDate"],
        last["date"],
        last["time"]
      );
    }
  }

  const conversationMessagesValue = row["conversationMessages"];
  if (Array.isArray(conversationMessagesValue) && conversationMessagesValue.length > 0) {
    const last = toObject(conversationMessagesValue[conversationMessagesValue.length - 1]);
    if (last) {
      candidates.push(
        last["sentAt"],
        last["sent_at"],
        last["createdAt"],
        last["created_at"],
        last["updatedAt"],
        last["updated_at"],
        last["messageDate"],
        last["date"],
        last["time"],
        last["messageSentOn"],
        last["messageReceivedOn"]
      );
    }
  }

  return candidates;
}

function extractDateLikeKeys(value: unknown): string[] {
  const row = toObject(value);
  if (!row) return [];

  const keys = new Set<string>();
  for (const key of Object.keys(row)) {
    const lower = key.toLowerCase();
    if (lower.includes("date") || lower.includes("time") || lower.endsWith("at") || lower.endsWith("on")) {
      keys.add(`root.${key}`);
    }
  }

  const nestedCandidates = ["lastMessage", "last_message", "message", "latestMessage"];
  for (const nestedKey of nestedCandidates) {
    const nested = toObject(row[nestedKey]);
    if (!nested) continue;
    for (const key of Object.keys(nested)) {
      const lower = key.toLowerCase();
      if (lower.includes("date") || lower.includes("time") || lower.endsWith("at") || lower.endsWith("on")) {
        keys.add(`${nestedKey}.${key}`);
      }
    }
  }

  const messagesValue = row["messages"];
  if (Array.isArray(messagesValue) && messagesValue.length > 0) {
    const sampleMessage = toObject(messagesValue[messagesValue.length - 1]);
    if (sampleMessage) {
      for (const key of Object.keys(sampleMessage)) {
        const lower = key.toLowerCase();
        if (lower.includes("date") || lower.includes("time") || lower.endsWith("at") || lower.endsWith("on")) {
          keys.add(`messages[].${key}`);
        }
      }
    }
  }

  return Array.from(keys).slice(0, 30);
}

function extractContentLikeKeys(value: unknown): string[] {
  const row = toObject(value);
  if (!row) return [];

  const matches = new Set<string>();
  const isContentKey = (key: string) => {
    const lower = key.toLowerCase();
    return (
      lower.includes("message") ||
      lower.includes("text") ||
      lower.includes("body") ||
      lower.includes("content") ||
      lower.includes("subject") ||
      lower.includes("snippet") ||
      lower.includes("preview")
    );
  };

  for (const key of Object.keys(row)) {
    if (isContentKey(key)) matches.add(`root.${key}`);
  }

  const nestedCandidates = ["lastMessage", "last_message", "message", "latestMessage", "Reservation", "reservation"];
  for (const nestedKey of nestedCandidates) {
    const nested = toObject(row[nestedKey]);
    if (!nested) continue;
    for (const key of Object.keys(nested)) {
      if (isContentKey(key)) matches.add(`${nestedKey}.${key}`);
    }
  }

  const messagesValue = row["messages"];
  if (Array.isArray(messagesValue) && messagesValue.length > 0) {
    const sampleMessage = toObject(messagesValue[messagesValue.length - 1]);
    if (sampleMessage) {
      for (const key of Object.keys(sampleMessage)) {
        if (isContentKey(key)) matches.add(`messages[].${key}`);
      }
    }
  }

  return Array.from(matches).slice(0, 30);
}

function parseHostawayMessageRow(value: unknown, timezone: string): HostawayParseResult {
  const row = toObject(value);
  if (!row) return { ok: false, reason: "missing_id" };

  const id = pickString(row, ["id", "messageId", "message_id", "conversationId", "conversation_id", "threadId", "thread_id"]);
  if (!id) return { ok: false, reason: "missing_id" };

  const dateCandidates = extractMessageDateCandidates(row);

  const messageDate = dateCandidates
    .map((candidate) => parseDateToLocalDate(candidate, timezone))
    .find((candidate): candidate is string => Boolean(candidate));
  if (!messageDate) return { ok: false, reason: "missing_date" };

  const guest =
    toObject(row["guest"]) ??
    toObject(row["customer"]) ??
    toObject(row["sender"]) ??
    toObject(row["primaryGuest"]);
  const guestName =
    pickString(row, ["guestName", "senderName", "customerName", "name"]) ??
    (guest ? pickString(guest, ["name", "fullName", "firstName"]) : undefined);

  const property = toObject(row["listing"]) ?? toObject(row["property"]);
  const propertyName =
    pickString(row, ["listingName", "propertyName", "listing_name", "property_name"]) ??
    (property ? pickString(property, ["name", "title", "nickname"]) : undefined);

  const propertyId =
    pickString(row, ["listingMapId", "listingId", "listing_id", "propertyId", "property_id"]) ??
    (property ? pickString(property, ["id", "listingMapId", "listingId", "propertyId"]) : undefined);

  const reservationId = pickString(row, [
    "reservationId",
    "reservation_id",
    "bookingId",
    "booking_id",
    "reservationMapId",
    "reservation_map_id"
  ]);
  const content = extractMessageContent(row);
  if (!content) return { ok: false, reason: "missing_content" };

  const decorated = [
    guestName ? `Guest: ${guestName}` : undefined,
    propertyName ? `Property: ${propertyName}` : undefined,
    reservationId ? `Reservation: ${reservationId}` : undefined,
    content
  ]
    .filter((item): item is string => Boolean(item))
    .join("\n");

  const sourceReference = reservationId ? `hostaway_message:${id};reservationId:${reservationId}` : `hostaway_message:${id}`;

  return {
    ok: true,
    row: {
      id,
      messageDate,
      rawText: decorated,
      propertyId,
      sourceReference
    }
  };
}

async function fetchHostawayPagedCollection(params: {
  apiBaseUrl: string;
  token: string;
  endpoint: string;
  maxPages: number;
}): Promise<unknown[]> {
  const all: unknown[] = [];
  const baseUrl = normalizeApiBaseUrl(params.apiBaseUrl);
  const limit = 200;

  for (let page = 0; page < params.maxPages; page += 1) {
    const offset = page * limit;
    const url = `${baseUrl}${params.endpoint}${params.endpoint.includes("?") ? "&" : "?"}limit=${limit}&offset=${offset}`;
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${params.token}`,
        "Content-Type": "application/json"
      }
    });

    if (!response.ok) {
      if (response.status === 404) {
        break;
      }
      throw new Error(`Hostaway ${params.endpoint} failed with HTTP ${response.status}`);
    }

    const body = (await response.json()) as unknown;
    const items = extractCollection(body);
    all.push(...items);
    if (items.length < limit) break;
  }

  return all;
}

async function fetchHostawayMessagesForAccount(params: {
  accountId: string;
  apiBaseUrl: string;
  token: string;
  date: string;
  timezone: string;
  maxPages: number;
}): Promise<{ messages: HostawayMessageRow[]; diagnostics: HostawayEndpointDiagnostic[]; warnings: string[] }> {
  const candidates = ["/v1/messages", "/v1/conversations"];
  const parsed: HostawayMessageRow[] = [];
  const diagnostics: HostawayEndpointDiagnostic[] = [];
  const warnings: string[] = [];

  for (const endpoint of candidates) {
    let rows: unknown[] = [];
    try {
      rows = await fetchHostawayPagedCollection({
        apiBaseUrl: params.apiBaseUrl,
        token: params.token,
        endpoint,
        maxPages: params.maxPages
      });
    } catch (error) {
      const message = (error as Error).message;
      const statusMatch = /HTTP\s+(\d{3})/.exec(message);
      diagnostics.push({
        accountId: params.accountId,
        endpoint,
        status: "http_error",
        fetchedRows: 0,
        parsedRows: 0,
        matchedDateRows: 0,
        rejectedMissingId: 0,
        rejectedMissingDate: 0,
        rejectedMissingContent: 0,
        httpStatus: statusMatch ? Number(statusMatch[1]) : undefined,
        message
      });
      continue;
    }

    let parsedRows = 0;
    let matchedDateRows = 0;
    let rejectedMissingId = 0;
    let rejectedMissingDate = 0;
    let rejectedMissingContent = 0;
    let sampleDateLikeKeys: string[] | undefined;
    let sampleContentLikeKeys: string[] | undefined;

    for (const value of rows) {
      const parsedResult = parseHostawayMessageRow(value, params.timezone);
      if (!parsedResult.ok) {
        if (parsedResult.reason === "missing_id") rejectedMissingId += 1;
        if (parsedResult.reason === "missing_date") {
          rejectedMissingDate += 1;
          if (!sampleDateLikeKeys) {
            const keys = extractDateLikeKeys(value);
            if (keys.length) sampleDateLikeKeys = keys;
          }
        }
        if (parsedResult.reason === "missing_content") {
          rejectedMissingContent += 1;
          if (!sampleContentLikeKeys) {
            const keys = extractContentLikeKeys(value);
            if (keys.length) sampleContentLikeKeys = keys;
          }
        }
        continue;
      }

      parsedRows += 1;
      if (parsedResult.row.messageDate !== params.date) continue;
      matchedDateRows += 1;
      parsed.push(parsedResult.row);
    }

    diagnostics.push({
      accountId: params.accountId,
      endpoint,
      status: "ok",
      fetchedRows: rows.length,
      parsedRows,
      matchedDateRows,
      rejectedMissingId,
      rejectedMissingDate,
      rejectedMissingContent,
      sampleDateLikeKeys,
      sampleContentLikeKeys
    });

    if (parsed.length > 0) {
      return { messages: parsed, diagnostics, warnings };
    }
  }

  const authOrForbidden = diagnostics
    .filter((diag) => diag.status === "http_error")
    .some((diag) => diag.httpStatus === 401 || diag.httpStatus === 403);

  if (authOrForbidden) {
    warnings.push("Hostaway messaging endpoint access denied (401/403). Check token scope/permissions for messages.");
  }

  const anyFetched = diagnostics.some((diag) => diag.fetchedRows > 0);
  if (!anyFetched) {
    warnings.push("No rows returned from Hostaway messaging endpoints for this account/date.");
  }

  return { messages: parsed, diagnostics, warnings };
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function createConversation(input: ConversationIntakeInput): Promise<{ id: string }> {
  const local = await readCollection<LocalConversation>("raw_conversations");
  const id = randomUUID();
  local.push({
    id,
    clientId: input.clientId,
    hostawayAccountId: input.hostawayAccountId,
    propertyId: input.propertyId,
    sourceType: input.sourceType,
    conversationDate: input.conversationDate,
    sourceReference: input.sourceReference,
    importedFilename: undefined,
    rawText: input.rawText,
    createdAt: new Date().toISOString()
  });
  await writeCollection("raw_conversations", local);
  return { id };
}

export async function importConversationBatch(input: ConversationBatchImportInput): Promise<{ inserted: number }> {
  const rows = input.items.map((item) => ({
    client_id: input.clientId,
    hostaway_account_id: input.hostawayAccountId ?? null,
    property_id: input.propertyId ?? null,
    source_type: input.sourceType,
    conversation_date: item.conversationDate ?? input.defaultConversationDate,
    raw_text: item.rawText,
    source_reference: item.sourceReference ?? null,
    imported_filename: input.importedFilename ?? null
  }));

  const local = await readCollection<LocalConversation>("raw_conversations");
  for (const row of rows) {
    local.push({
      id: randomUUID(),
      clientId: row.client_id,
      hostawayAccountId: row.hostaway_account_id ?? undefined,
      propertyId: row.property_id ?? undefined,
      sourceType: row.source_type,
      conversationDate: row.conversation_date,
      sourceReference: row.source_reference ?? undefined,
      importedFilename: row.imported_filename ?? undefined,
      rawText: row.raw_text,
      createdAt: new Date().toISOString()
    });
  }
  await writeCollection("raw_conversations", local);
  return { inserted: rows.length };
}

export async function listConversations(filters: ConversationListFilters): Promise<ConversationRecord[]> {
  const local = await readCollection<LocalConversation>("raw_conversations");
  return local
    .filter((row) => (filters.date ? row.conversationDate === filters.date : true))
    .filter((row) => (filters.clientId ? row.clientId === filters.clientId : true))
    .filter((row) => (filters.hostawayAccountId ? row.hostawayAccountId === filters.hostawayAccountId : true))
    .filter((row) => (filters.propertyId ? row.propertyId === filters.propertyId : true))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, filters.limit ?? 100);
}

export type ExtractionConversation = {
  id: string;
  clientId: string;
  hostawayAccountId?: string;
  propertyId?: string;
  sourceType: ConversationRecord["sourceType"];
  conversationDate: string;
  rawText: string;
  sourceReference?: string;
};

export async function listConversationsForExtraction(params: {
  date: string;
  clientId?: string;
  hostawayAccountId?: string;
  propertyId?: string;
  maxConversations: number;
}): Promise<ExtractionConversation[]> {
  const records = await listConversations({
    date: params.date,
    clientId: params.clientId,
    hostawayAccountId: params.hostawayAccountId,
    propertyId: params.propertyId,
    limit: params.maxConversations
  });

  return records.map((row) => ({
    id: row.id,
    clientId: row.clientId,
    hostawayAccountId: row.hostawayAccountId,
    propertyId: row.propertyId,
    sourceType: row.sourceType,
    conversationDate: row.conversationDate || todayIsoDate(),
    rawText: row.rawText,
    sourceReference: row.sourceReference
  }));
}

export async function ingestHostawayMessagesForDate(
  input: HostawayMessageIngestInput
): Promise<HostawayMessageIngestResult> {
  const settings = await getRuntimeSettings();
  const timezone = settings.defaultTimezone || "Europe/London";
  const maxPages = Math.max(1, input.maxPages ?? 50);

  const targetAccounts = settings.hostawayAccounts.filter(
    (account) => account.active && account.token && (!input.hostawayAccountId || account.id === input.hostawayAccountId)
  );

  if (targetAccounts.length === 0) {
    return {
      date: input.date,
      accountsProcessed: 0,
      fetched: 0,
      inserted: 0,
      skipped: 0
    };
  }

  let fetched = 0;
  let inserted = 0;
  let skipped = 0;
  const warnings: string[] = [];
  const endpointDiagnostics: HostawayEndpointDiagnostic[] = [];

  for (const account of targetAccounts) {
    const token = account.token;
    if (!token) continue;

    const ingestResult = await fetchHostawayMessagesForAccount({
      accountId: account.id,
      apiBaseUrl: account.apiBaseUrl,
      token,
      date: input.date,
      timezone,
      maxPages
    });
    const messages = ingestResult.messages;
    endpointDiagnostics.push(...ingestResult.diagnostics);
    warnings.push(...ingestResult.warnings);
    fetched += messages.length;

    if (messages.length === 0) {
      continue;
    }

    const existingRefs = new Set<string>();

    const local = await readCollection<LocalConversation>("raw_conversations");
    for (const row of local) {
      if (row.conversationDate !== input.date) continue;
      if (row.hostawayAccountId !== account.id) continue;
      if (row.sourceReference) existingRefs.add(row.sourceReference);
    }

    const rows = messages.filter((row) => {
      if (existingRefs.has(row.sourceReference)) {
        skipped += 1;
        return false;
      }
      return true;
    });

    if (rows.length === 0) continue;

    const localForWrite = await readCollection<LocalConversation>("raw_conversations");
    const now = new Date().toISOString();
    for (const row of rows) {
      localForWrite.push({
        id: randomUUID(),
        clientId: LOCAL_FALLBACK_CLIENT_ID,
        hostawayAccountId: account.id,
        propertyId: row.propertyId,
        sourceType: "guest_message",
        conversationDate: input.date,
        sourceReference: row.sourceReference,
        importedFilename: "hostaway-auto-sync",
        rawText: row.rawText,
        createdAt: now
      });
    }
    await writeCollection("raw_conversations", localForWrite);
    inserted += rows.length;
  }

  const ingestionRuns = await readCollection<IngestionRunRecord>("ingestion_runs");
  ingestionRuns.push({
    id: randomUUID(),
    date: input.date,
    createdAt: new Date().toISOString(),
    accountsProcessed: targetAccounts.length,
    fetched,
    inserted,
    skipped,
    warnings: Array.from(new Set(warnings)),
    endpointDiagnostics
  });
  await writeCollection("ingestion_runs", ingestionRuns.slice(-200));

  return {
    date: input.date,
    accountsProcessed: targetAccounts.length,
    fetched,
    inserted,
    skipped,
    warnings: warnings.length ? Array.from(new Set(warnings)) : undefined,
    endpointDiagnostics: endpointDiagnostics.length ? endpointDiagnostics : undefined
  };
}
