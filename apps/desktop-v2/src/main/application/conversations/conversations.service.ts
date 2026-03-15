import { randomUUID } from "node:crypto";
import { DateTime } from "luxon";
import { readCollection, writeCollection } from "../../infra/db/local-json.store";
import { getRuntimeSettings } from "../settings/settings.runtime";
import type { ConversationRecord } from "../../../shared/schemas";

const TZ = "Europe/London";

function toObj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function pickStr(src: Record<string, unknown>, keys: string[]): string | undefined {
  for (const k of keys) {
    const v = src[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number") return String(v);
  }
  return undefined;
}

function toLocalDate(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;

  if (typeof value === "number") {
    const ms = value > 1e12 ? value : value * 1000;
    const dt = DateTime.fromMillis(ms, { zone: "utc" }).setZone(TZ);
    return dt.isValid ? (dt.toISODate() ?? undefined) : undefined;
  }

  const text = typeof value === "string" ? value.trim() : String(value).trim();
  if (!text) return undefined;

  if (/^\d{10,13}$/.test(text)) {
    const n = Number(text);
    const ms = text.length >= 13 ? n : n * 1000;
    const dt = DateTime.fromMillis(ms, { zone: "utc" }).setZone(TZ);
    return dt.isValid ? (dt.toISODate() ?? undefined) : undefined;
  }

  const iso = DateTime.fromISO(text, { setZone: true });
  if (iso.isValid) return iso.setZone(TZ).toISODate() ?? undefined;

  const jsDate = new Date(text);
  if (!isNaN(jsDate.getTime())) {
    const dt = DateTime.fromJSDate(jsDate, { zone: "utc" }).setZone(TZ);
    return dt.isValid ? (dt.toISODate() ?? undefined) : undefined;
  }

  return text.length >= 10 ? text.slice(0, 10) : undefined;
}

function extractContent(row: Record<string, unknown>): string | undefined {
  const direct = pickStr(row, ["message", "body", "text", "content", "lastMessage", "subject", "snippet"]);
  if (direct) return direct;

  const nested =
    toObj(row["lastMessage"]) ??
    toObj(row["last_message"]) ??
    toObj(row["message"]) ??
    toObj(row["latestMessage"]);
  if (nested) {
    const fromNested = pickStr(nested, ["message", "body", "text", "content", "subject"]);
    if (fromNested) return fromNested;
  }

  const msgs = row["conversationMessages"] ?? row["messages"];
  if (Array.isArray(msgs) && msgs.length > 0) {
    const last = toObj(msgs[msgs.length - 1]);
    if (last) {
      return pickStr(last, ["message", "body", "text", "content", "messageText"]);
    }
  }

  return undefined;
}

/** Extract response timing from conversationMessages array */
function extractResponseTiming(
  row: Record<string, unknown>
): { firstGuestMessageAt?: string; firstHostResponseAt?: string; responseTimeMinutes?: number } {
  const msgs = row["conversationMessages"] ?? row["messages"];
  if (!Array.isArray(msgs) || msgs.length === 0) return {};

  let firstGuestAt: Date | undefined;
  let firstHostAt: Date | undefined;

  for (const m of msgs) {
    const msg = toObj(m);
    if (!msg) continue;

    const role = pickStr(msg, ["senderRole", "sender_role", "senderType", "sender_type", "type"]);
    const isGuest = role ? ["guest", "traveler", "customer"].includes(role.toLowerCase()) : false;
    const isHost = role
      ? ["host", "owner", "manager", "property_manager", "system"].includes(role.toLowerCase())
      : false;

    const tsStr = pickStr(msg, ["sentOn", "sent_on", "sentAt", "sent_at", "createdAt", "created_at", "date", "time"]);
    if (!tsStr) continue;

    const ts = new Date(tsStr);
    if (isNaN(ts.getTime())) continue;

    if (isGuest && !firstGuestAt) firstGuestAt = ts;
    if (isHost && firstGuestAt && !firstHostAt && ts > firstGuestAt) firstHostAt = ts;
  }

  if (!firstGuestAt) return {};

  const result: ReturnType<typeof extractResponseTiming> = {
    firstGuestMessageAt: firstGuestAt.toISOString()
  };

  if (firstHostAt) {
    result.firstHostResponseAt = firstHostAt.toISOString();
    result.responseTimeMinutes = Math.round((firstHostAt.getTime() - firstGuestAt.getTime()) / 60000);
  }

  return result;
}

function buildDecorated(row: Record<string, unknown>, content: string): string {
  const parts: string[] = [];

  const guestName = pickStr(row, ["guestName", "senderName", "customerName", "name"]);
  const guest = toObj(row["guest"]) ?? toObj(row["customer"]);
  const resolvedGuest = guestName ?? (guest ? pickStr(guest, ["name", "fullName", "firstName"]) : undefined);

  const propertyName = pickStr(row, ["listingName", "listing_name", "propertyName"]);

  const reservationId = pickStr(row, [
    "reservationId",
    "reservation_id",
    "reservationMapId",
    "bookingId"
  ]);

  if (resolvedGuest) parts.push(`Guest: ${resolvedGuest}`);
  if (propertyName) parts.push(`Property: ${propertyName}`);
  if (reservationId) parts.push(`Reservation: ${reservationId}`);
  parts.push(content);

  return parts.join("\n");
}

async function fetchPaged(
  base: string,
  endpoint: string,
  token: string,
  maxPages = 20
): Promise<unknown[]> {
  const all: unknown[] = [];
  const limit = 200;

  for (let page = 0; page < maxPages; page++) {
    const sep = endpoint.includes("?") ? "&" : "?";
    const url = `${base}${endpoint}${sep}limit=${limit}&offset=${page * limit}`;

    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }
    });

    if (!resp.ok) {
      if (resp.status === 404) break;
      throw new Error(`Hostaway ${endpoint} returned HTTP ${resp.status}`);
    }

    const body = (await resp.json()) as unknown;
    const obj = toObj(body);
    const items = obj
      ? Array.isArray(obj["result"])
        ? (obj["result"] as unknown[])
        : obj["result"]
        ? [obj["result"]]
        : []
      : [];

    all.push(...items);
    if (items.length < limit) break;
  }

  return all;
}

export async function ingestConversationsForDate(params: {
  date: string;
  hostawayAccountId?: string;
  maxPages?: number;
}): Promise<{ inserted: number; skipped: number; accountsProcessed: number }> {
  const settings = await getRuntimeSettings();
  const { date, maxPages = 30 } = params;

  const accounts = settings.resolvedAccounts.filter(
    (a) =>
      a.active && a.token && (!params.hostawayAccountId || a.id === params.hostawayAccountId)
  );

  if (accounts.length === 0) {
    return { inserted: 0, skipped: 0, accountsProcessed: 0 };
  }

  let inserted = 0;
  let skipped = 0;

  for (const account of accounts) {
    const base = account.apiBaseUrl.endsWith("/")
      ? account.apiBaseUrl.slice(0, -1)
      : account.apiBaseUrl;
    const token = account.token!;

    let rows: unknown[] = [];
    try {
      rows = await fetchPaged(base, "/v1/conversations", token, maxPages);
      if (rows.length === 0) {
        rows = await fetchPaged(base, "/v1/messages", token, maxPages);
      }
    } catch {
      // Non-fatal: this account skipped
      continue;
    }

    const existing = await readCollection<ConversationRecord>("raw_conversations");
    const existingRefs = new Set(
      existing
        .filter((c) => c.conversationDate === date && c.hostawayAccountId === account.id)
        .map((c) => c.sourceReference)
        .filter(Boolean)
    );

    const toInsert: ConversationRecord[] = [];
    const now = new Date().toISOString();

    for (const value of rows) {
      const row = toObj(value);
      if (!row) continue;

      const id = pickStr(row, [
        "id",
        "conversationId",
        "conversation_id",
        "messageId",
        "message_id",
        "threadId"
      ]);
      if (!id) continue;

      // Determine date
      const dateCandidates = [
        row["sentAt"],
        row["sent_at"],
        row["createdAt"],
        row["created_at"],
        row["updatedAt"],
        row["updated_at"],
        row["lastMessageAt"],
        row["checkInDate"],
        row["arrivalDate"]
      ];

      const nested =
        toObj(row["lastMessage"]) ?? toObj(row["last_message"]) ?? toObj(row["latestMessage"]);
      if (nested) {
        dateCandidates.push(nested["sentAt"], nested["createdAt"]);
      }

      const msgs = row["conversationMessages"] ?? row["messages"];
      if (Array.isArray(msgs) && msgs.length > 0) {
        const last = toObj(msgs[msgs.length - 1]);
        if (last) dateCandidates.push(last["sentAt"], last["createdAt"], last["sent_at"]);
      }

      const messageDate = dateCandidates.map(toLocalDate).find(Boolean);
      if (!messageDate || messageDate !== date) continue;

      const content = extractContent(row);
      if (!content) continue;

      const sourceRef = `conv:${id}`;
      if (existingRefs.has(sourceRef)) {
        skipped++;
        continue;
      }

      const propertyId = pickStr(row, ["listingMapId", "listingId", "propertyId", "listing_id"]);
      const timing = extractResponseTiming(row);

      toInsert.push({
        id: randomUUID(),
        hostawayAccountId: account.id,
        propertyId,
        conversationDate: date,
        rawText: buildDecorated(row, content),
        sourceReference: sourceRef,
        ...timing,
        createdAt: now
      });
    }

    if (toInsert.length > 0) {
      const all = await readCollection<ConversationRecord>("raw_conversations");
      await writeCollection("raw_conversations", [...all, ...toInsert]);
      inserted += toInsert.length;
    }
  }

  return { inserted, skipped, accountsProcessed: accounts.length };
}

export async function listConversations(filters: {
  date?: string;
  hostawayAccountId?: string;
  limit?: number;
}): Promise<ConversationRecord[]> {
  const all = await readCollection<ConversationRecord>("raw_conversations");
  return all
    .filter((c) => (!filters.date || c.conversationDate === filters.date))
    .filter((c) => (!filters.hostawayAccountId || c.hostawayAccountId === filters.hostawayAccountId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, filters.limit ?? 200);
}
