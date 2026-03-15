import { randomUUID } from "node:crypto";
import { app } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import type {
  DailySummaryExportFileResult,
  DailySummaryExportInput,
  DailySummaryExportResult,
  DailySummaryGenerateInput,
  DailySummaryHistoryFilters,
  DailySummaryRecord,
  DailySummaryUpdateInput,
  ExtractedEvent,
  OperationLogRecord
} from "@str-ops/shared-contracts";
import { readCollection, writeCollection } from "../../infra/db/local-json.store";
import { getRuntimeSettings } from "../settings/settings.runtime";

type LocalDailyMetric = {
  metricDate: string;
  clientId?: string;
  hostawayAccountId?: string;
  propertyId?: string;
  occupancyPercent?: number;
  occupancy_percent?: number;
  anr?: number;
  checkinsCount?: number;
  checkins_count?: number;
  checkoutsCount?: number;
  checkouts_count?: number;
};

type LocalEscalation = {
  id: string;
  escalationDate: string;
  clientId?: string;
  hostawayAccountId?: string;
  propertyId?: string;
  reason: string;
  status: "open" | "resolved" | "scheduled" | "pending";
};

type SummaryScopeFilters = {
  date: string;
  clientId?: string;
  hostawayAccountId?: string;
  propertyId?: string;
};

type GuestExperienceInsights = {
  conversationsTodayCount: number;
  conversationJourney: {
    inHouse: number;
    departed: number;
    upcoming: number;
    unlinked: number;
    inHouseReferences: string[];
    departedReferences: string[];
    upcomingReferences: string[];
  };
  conversationSignalsCount: number;
  unresolvedEventsCount: number;
  unresolvedGuestProblemsCount: number;
  sentimentCounts: {
    calm: number;
    unhappy: number;
    frustrated: number;
    angry: number;
    unknown: number;
  };
  satisfactionLabel: string;
  satisfactionScore: number;
  topUnresolvedProblemTypes: string[];
};

type LocalConversation = {
  id: string;
  clientId: string;
  hostawayAccountId?: string;
  propertyId?: string;
  conversationDate: string;
  sourceReference?: string;
};

type ScopedEvent = ExtractedEvent & {
  clientId?: string;
  hostawayAccountId?: string;
  propertyId?: string;
};

type ConversationSummaryRow = {
  id: string;
  clientId: string;
  hostawayAccountId?: string;
  propertyId?: string;
  conversationDate: string;
  sourceReference?: string;
};

type ReservationWindow = {
  id: string;
  propertyId?: string;
  propertyName?: string;
  guestName?: string;
  arrivalDate?: string;
  departureDate?: string;
};

type ConversationJourneyStats = GuestExperienceInsights["conversationJourney"];

const GUEST_ISSUE_CATEGORIES = new Set([
  "guest_issue",
  "late_checkout",
  "access_issue",
  "noise_complaint",
  "payment_issue",
  "parking_issue",
  "lock_issue",
  "owner_concern",
  "client_concern"
]);

const MAINTENANCE_CATEGORIES = new Set([
  "maintenance",
  "hvac_issue",
  "wifi_issue",
  "pool_issue",
  "appliance_issue",
  "safety_issue"
]);

const CLEANER_CATEGORIES = new Set(["cleaner_issue", "housekeeping_issue"]);
const REVIEW_CATEGORIES = new Set(["review"]);

function uniq(items: string[]): string[] {
  return Array.from(new Set(items.map((item) => item.trim()).filter(Boolean)));
}

function linesOrNone(items: string[]): string {
  if (items.length === 0) return "None";
  return items.join("\n\n");
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function toNumber(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function metricNumber(row: LocalDailyMetric, camelKey: keyof LocalDailyMetric, snakeKey: keyof LocalDailyMetric): number {
  const camel = row[camelKey];
  if (camel !== undefined && camel !== null) return toNumber(camel);
  const snake = row[snakeKey];
  if (snake !== undefined && snake !== null) return toNumber(snake);
  return 0;
}

function severityRank(severity: ExtractedEvent["severity"]): number {
  if (severity === "critical") return 4;
  if (severity === "high") return 3;
  if (severity === "medium") return 2;
  return 1;
}

function formatScopeLabel(filters: SummaryScopeFilters): string {
  const parts: string[] = [];
  if (filters.clientId) parts.push(`client ${filters.clientId}`);
  if (filters.hostawayAccountId) parts.push(`account ${filters.hostawayAccountId}`);
  if (filters.propertyId) parts.push(`property ${filters.propertyId}`);
  if (parts.length === 0) return "all configured properties";
  return parts.join(" | ");
}

function summarizeTopProblemTypes(events: ExtractedEvent[], logs: OperationLogRecord[]): string[] {
  const counts = new Map<string, number>();

  for (const event of events) {
    if (event.status === "resolved") continue;
    const key = event.subcategory?.trim() || event.category.trim();
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  for (const log of logs) {
    if (log.status === "resolved") continue;
    const key = log.subcategory?.trim() || log.category.trim();
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, count]) => `${name} (${count})`);
}

function computeGuestExperienceInsights(
  events: ExtractedEvent[],
  logs: OperationLogRecord[],
  conversationsTodayCount: number,
  conversationJourney: GuestExperienceInsights["conversationJourney"]
): GuestExperienceInsights {
  const unresolvedEvents = events.filter((event) => event.status !== "resolved");
  const unresolvedLogs = logs.filter((log) => log.status !== "resolved");

  const unresolvedGuestProblemsCount =
    unresolvedEvents.filter((event) => GUEST_ISSUE_CATEGORIES.has(event.category)).length +
    unresolvedLogs.filter((log) => GUEST_ISSUE_CATEGORIES.has(log.category)).length;

  const sentimentCounts = {
    calm: events.filter((event) => event.guestSentiment === "calm").length,
    unhappy: events.filter((event) => event.guestSentiment === "unhappy").length,
    frustrated: events.filter((event) => event.guestSentiment === "frustrated").length,
    angry: events.filter((event) => event.guestSentiment === "angry").length,
    unknown: events.filter((event) => event.guestSentiment === "unknown").length
  };

  const uniqueConversationSignals = new Set(
    events
      .map((event) => event.rawConversationId)
      .filter((id): id is string => typeof id === "string" && id.length > 0)
  );

  const highestOpenSeverity = unresolvedEvents.reduce((current, event) => Math.max(current, severityRank(event.severity)), 0);
  const unresolvedEscalationCount = unresolvedEvents.filter((event) => event.escalationFlag).length;

  const penalty =
    sentimentCounts.unhappy * 8 +
    sentimentCounts.frustrated * 15 +
    sentimentCounts.angry * 24 +
    unresolvedGuestProblemsCount * 5 +
    unresolvedEscalationCount * 6 +
    highestOpenSeverity * 4;

  const satisfactionScore = Math.round(clamp(100 - penalty, 0, 100));
  const satisfactionLabel =
    satisfactionScore >= 80 ? "Healthy" : satisfactionScore >= 60 ? "Monitor" : satisfactionScore >= 40 ? "At Risk" : "Critical";

  return {
    conversationsTodayCount,
    conversationJourney,
    conversationSignalsCount: uniqueConversationSignals.size || events.length,
    unresolvedEventsCount: unresolvedEvents.length + unresolvedLogs.length,
    unresolvedGuestProblemsCount,
    sentimentCounts,
    satisfactionLabel,
    satisfactionScore,
    topUnresolvedProblemTypes: summarizeTopProblemTypes(unresolvedEvents, unresolvedLogs)
  };
}

function composeSummaryText(params: {
  date: string;
  scopeLabel: string;
  occupancyPercent: number;
  anr: number;
  checkinsCount: number;
  checkoutsCount: number;
  guestExperience: GuestExperienceInsights;
  guestIssues: string[];
  maintenance: string[];
  cleaners: string[];
  reviews: string[];
  escalations: string[];
  includeExecutiveSummary: boolean;
}): string {
  const scopeLabel = params.scopeLabel.charAt(0).toUpperCase() + params.scopeLabel.slice(1);
  const unresolvedGuestIssuesText =
    params.guestExperience.unresolvedGuestProblemsCount > 0
      ? `${params.guestExperience.unresolvedGuestProblemsCount} open guest issue${params.guestExperience.unresolvedGuestProblemsCount === 1 ? "" : "s"} require follow-up.`
      : "No formally open guest issues were recorded.";
  const unresolvedItemsText =
    params.guestExperience.unresolvedEventsCount > 0
      ? `${params.guestExperience.unresolvedEventsCount} unresolved item${params.guestExperience.unresolvedEventsCount === 1 ? " remains" : "s remain"} under review.`
      : "No unresolved items remain in the current review queue.";
  const escalationSummary =
    params.escalations.length > 0
      ? params.escalations[0]
      : "No escalation-level risk was detected today.";

  const executiveSummarySection = params.includeExecutiveSummary
    ? [
        "1) Executive Summary",
        "",
        `Operations were relatively light today, with ${params.occupancyPercent.toFixed(2)}% occupancy, ${params.checkinsCount} check-ins, and ${params.checkoutsCount} check-outs.`,
        `Guest communication volume was moderate, with ${params.guestExperience.conversationsTodayCount} conversations handled and an overall ${params.guestExperience.satisfactionLabel.toLowerCase()} satisfaction score of ${params.guestExperience.satisfactionScore}/100.`,
        unresolvedGuestIssuesText,
        unresolvedItemsText,
        params.escalations.length > 0
          ? `One case carries refund/review risk and requires follow-up: ${escalationSummary}`
          : "No refund or review-risk escalations are open at this time.",
        ""
      ]
    : [];

  const section2Title = params.includeExecutiveSummary ? "2) Key Business Snapshot" : "1) Key Business Snapshot";
  const section3Title = params.includeExecutiveSummary ? "3) Priority Actions / Risks" : "2) Priority Actions / Risks";
  const section4Title = params.includeExecutiveSummary ? "4) Guest Experience Overview" : "3) Guest Experience Overview";
  const section5Title = params.includeExecutiveSummary ? "5) Guest References for Follow-up" : "4) Guest References for Follow-up";
  const section6Title = params.includeExecutiveSummary ? "6) Operations Support" : "5) Operations Support";
  const section7Title = params.includeExecutiveSummary ? "7) Notes" : "6) Notes";

  return [
    "Daily Operations Report",
    "",
    `Date: ${params.date}`,
    `Scope: ${scopeLabel}`,
    "Reporting basis: Conversation-date driven (activity reflects messages sent on this date, not strictly guest arrival/departure dates)",
    "",
    ...executiveSummarySection,
    section2Title,
    "",
    `Occupancy: ${params.occupancyPercent.toFixed(2)}%`,
    `ANR: ${params.anr.toFixed(2)}`,
    `Check-ins: ${params.checkinsCount}`,
    `Check-outs: ${params.checkoutsCount}`,
    "",
    section3Title,
    "Immediate attention",
    "",
    params.escalations.length > 0 ? "Escalation: Refund or review risk detected" : "Escalation: None",
    `Action: ${escalationSummary}`,
    `Status: ${params.guestExperience.unresolvedEventsCount > 0 ? "Follow-up required" : "No open risk"}`,
    "",
    "Open problem signals",
    "",
    `Total unresolved items: ${params.guestExperience.unresolvedEventsCount}`,
    "Top problem types:",
    linesOrNone(params.guestExperience.topUnresolvedProblemTypes),
    "",
    section4Title,
    "",
    `Guest conversations today: ${params.guestExperience.conversationsTodayCount}`,
    `Satisfaction score: ${params.guestExperience.satisfactionLabel} (${params.guestExperience.satisfactionScore}/100)`,
    `Conversation signals reviewed: ${params.guestExperience.conversationSignalsCount}`,
    `Open guest problems: ${params.guestExperience.unresolvedGuestProblemsCount}`,
    `Unresolved items: ${params.guestExperience.unresolvedEventsCount}`,
    "",
    "Messaging distribution",
    "",
    `In-house guests messaged: ${params.guestExperience.conversationJourney.inHouse}`,
    `Departed guests messaged: ${params.guestExperience.conversationJourney.departed}`,
    `Upcoming guests messaged: ${params.guestExperience.conversationJourney.upcoming}`,
    `Unlinked messages: ${params.guestExperience.conversationJourney.unlinked}`,
    "",
    "Sentiment signals",
    "",
    `Calm: ${params.guestExperience.sentimentCounts.calm}`,
    `Unhappy: ${params.guestExperience.sentimentCounts.unhappy}`,
    `Frustrated: ${params.guestExperience.sentimentCounts.frustrated}`,
    `Angry: ${params.guestExperience.sentimentCounts.angry}`,
    `Unknown: ${params.guestExperience.sentimentCounts.unknown}`,
    "",
    section5Title,
    "In-house",
    linesOrNone(params.guestExperience.conversationJourney.inHouseReferences),
    "",
    "Departed",
    linesOrNone(params.guestExperience.conversationJourney.departedReferences),
    "",
    "Upcoming",
    linesOrNone(params.guestExperience.conversationJourney.upcomingReferences),
    "",
    section6Title,
    "Maintenance",
    linesOrNone(params.maintenance),
    "",
    "Cleaners",
    linesOrNone(params.cleaners),
    "",
    "Reviews",
    linesOrNone(params.reviews),
    "",
    section7Title,
    "",
    params.guestExperience.unresolvedGuestProblemsCount === 0
      ? "No formally open guest issues are currently listed, though unresolved conversation items may remain in the system."
      : "Open guest issues are listed and should be tracked until resolved.",
    "",
    `This report is based on conversation activity recorded on ${params.date}.`
  ].join("\n");
}

function toRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object") return null;
  return value as Record<string, unknown>;
}

function pickValueAsString(source: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = source[key];
    if (value === null || value === undefined) continue;
    const normalized = String(value).trim();
    if (normalized.length > 0) return normalized;
  }
  return undefined;
}

function toDateOnly(value?: string): string | undefined {
  if (!value || value.length < 10) return undefined;
  return value.slice(0, 10);
}

function normalizeBaseUrl(url: string): string {
  return url.endsWith("/") ? url.slice(0, -1) : url;
}

function parseReservationReferenceCandidates(sourceReference?: string): string[] {
  if (!sourceReference) return [];
  const normalized = sourceReference.trim();
  if (!normalized) return [];

  const candidates = new Set<string>([normalized]);

  const explicitMatch = normalized.match(/(?:reservation|reservationId|reservation_id)\s*[:=]\s*([A-Za-z0-9_-]+)/i);
  if (explicitMatch?.[1]) candidates.add(explicitMatch[1]);

  const tokens = normalized.match(/[A-Za-z0-9_-]{4,}/g) ?? [];
  for (const token of tokens) candidates.add(token);

  return Array.from(candidates);
}

function buildReferenceLabel(reservation: ReservationWindow): string {
  const guest = reservation.guestName?.trim() || "Unknown guest";
  const property = reservation.propertyName?.trim() || reservation.propertyId?.trim() || "Unknown property";
  return `${guest} - ${property}`;
}

function pushUniqueReference(target: string[], value: string, max = 8): void {
  if (target.length >= max) return;
  if (!target.includes(value)) target.push(value);
}

async function listConversationsForDate(filters: SummaryScopeFilters): Promise<ConversationSummaryRow[]> {
  const local = await readCollection<LocalConversation>("raw_conversations");
  return local
    .filter((row) => row.conversationDate === filters.date)
    .filter((row) => (filters.clientId ? row.clientId === filters.clientId : true))
    .filter((row) => (filters.hostawayAccountId ? row.hostawayAccountId === filters.hostawayAccountId : true))
    .filter((row) => (filters.propertyId ? row.propertyId === filters.propertyId : true))
    .map((row) => ({
      id: row.id,
      clientId: row.clientId,
      hostawayAccountId: row.hostawayAccountId,
      propertyId: row.propertyId,
      conversationDate: row.conversationDate,
      sourceReference: row.sourceReference
    }));
}

async function fetchReservationWindowsByAccount(filters: SummaryScopeFilters): Promise<Map<string, Map<string, ReservationWindow>>> {
  const settings = await getRuntimeSettings();
  const targetAccounts = settings.hostawayAccounts.filter(
    (account) => account.active && account.token && (!filters.hostawayAccountId || account.id === filters.hostawayAccountId)
  );

  const accountMap = new Map<string, Map<string, ReservationWindow>>();

  for (const account of targetAccounts) {
    const token = account.token;
    if (!token) continue;

    const baseUrl = normalizeBaseUrl(account.apiBaseUrl);
    const reservationMap = new Map<string, ReservationWindow>();
    const listingNameById = new Map<string, string>();
    const limit = 500;

    for (let page = 0; page < 10; page += 1) {
      const offset = page * limit;
      const listingUrl = `${baseUrl}/v1/listings?limit=${limit}&offset=${offset}`;

      let listingResponse: Response;
      try {
        listingResponse = await fetch(listingUrl, {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
          }
        });
      } catch {
        break;
      }

      if (!listingResponse.ok) break;

      let listingBody: unknown;
      try {
        listingBody = await listingResponse.json();
      } catch {
        break;
      }

      const listingTop = toRecord(listingBody);
      const listingResult = listingTop?.["result"];
      const listingRows = Array.isArray(listingResult) ? listingResult : listingResult ? [listingResult] : [];

      for (const listingValue of listingRows) {
        const listing = toRecord(listingValue);
        if (!listing) continue;
        const listingId = pickValueAsString(listing, ["id", "listingMapId", "listing_id", "listingId"]);
        const listingName = pickValueAsString(listing, ["name", "listingName", "title", "nickname"]);
        if (listingId && listingName) {
          listingNameById.set(listingId, listingName);
        }
      }

      if (listingRows.length < limit) break;
    }

    for (let page = 0; page < 20; page += 1) {
      const offset = page * limit;
      const targetUrl = `${baseUrl}/v1/reservations?limit=${limit}&offset=${offset}`;

      let response: Response;
      try {
        response = await fetch(targetUrl, {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
          }
        });
      } catch {
        break;
      }

      if (!response.ok) {
        break;
      }

      let body: unknown;
      try {
        body = await response.json();
      } catch {
        break;
      }

      const top = toRecord(body);
      const result = top?.["result"];
      const rows = Array.isArray(result) ? result : result ? [result] : [];

      for (const rowValue of rows) {
        const row = toRecord(rowValue);
        if (!row) continue;

        const id = pickValueAsString(row, ["id", "reservationId", "reservation_id"]);
        if (!id) continue;

        const arrivalDate = toDateOnly(
          pickValueAsString(row, ["checkInDate", "checkinDate", "check_in_date", "arrivalDate", "arrival_date", "arrival"])
        );
        const departureDate = toDateOnly(
          pickValueAsString(row, ["checkOutDate", "checkoutDate", "check_out_date", "departureDate", "departure_date", "departure"])
        );
        const propertyId = pickValueAsString(row, ["listingMapId", "listingId", "propertyId", "listing_id", "property_id"]);
        const propertyNameFromReservation = pickValueAsString(row, ["listingName", "propertyName", "listing_name", "property_name"]);
        const propertyName = (propertyId ? listingNameById.get(propertyId) : undefined) ?? propertyNameFromReservation;

        const guestRecord =
          toRecord(row["guest"]) ??
          toRecord(row["customer"]) ??
          toRecord(row["primaryGuest"]) ??
          toRecord(row["reservationGuest"]);

        const guestName =
          pickValueAsString(row, ["guestName", "primaryGuestName", "guest_name", "customerName"]) ??
          (guestRecord
            ? pickValueAsString(guestRecord, ["name", "fullName", "firstName", "guestName", "customerName"])
            : undefined);

        reservationMap.set(id, {
          id,
          propertyId,
          propertyName,
          guestName,
          arrivalDate,
          departureDate
        });
      }

      if (rows.length < limit) break;
    }

    accountMap.set(account.id, reservationMap);
  }

  return accountMap;
}

async function classifyConversationJourney(
  filters: SummaryScopeFilters,
  conversations: ConversationSummaryRow[]
): Promise<ConversationJourneyStats> {
  if (conversations.length === 0) {
    return {
      inHouse: 0,
      departed: 0,
      upcoming: 0,
      unlinked: 0,
      inHouseReferences: [],
      departedReferences: [],
      upcomingReferences: []
    };
  }

  const byAccount = await fetchReservationWindowsByAccount(filters);
  const merged = new Map<string, ReservationWindow>();
  for (const accountReservations of byAccount.values()) {
    for (const [reservationId, reservation] of accountReservations.entries()) {
      if (!merged.has(reservationId)) merged.set(reservationId, reservation);
    }
  }

  const counts: ConversationJourneyStats = {
    inHouse: 0,
    departed: 0,
    upcoming: 0,
    unlinked: 0,
    inHouseReferences: [],
    departedReferences: [],
    upcomingReferences: []
  };

  for (const conversation of conversations) {
    const candidates = parseReservationReferenceCandidates(conversation.sourceReference);
    if (candidates.length === 0) {
      counts.unlinked += 1;
      continue;
    }

    const accountReservations = conversation.hostawayAccountId ? byAccount.get(conversation.hostawayAccountId) : undefined;
    let reservation: ReservationWindow | undefined;

    for (const candidate of candidates) {
      reservation = accountReservations?.get(candidate) ?? merged.get(candidate);
      if (reservation) break;
    }

    if (!reservation) {
      counts.unlinked += 1;
      continue;
    }

    if (filters.propertyId && reservation.propertyId && reservation.propertyId !== filters.propertyId) {
      counts.unlinked += 1;
      continue;
    }

    if (!reservation.arrivalDate || !reservation.departureDate) {
      counts.unlinked += 1;
      continue;
    }

    const ref = buildReferenceLabel(reservation);

    if (reservation.arrivalDate <= filters.date && filters.date < reservation.departureDate) {
      counts.inHouse += 1;
      pushUniqueReference(counts.inHouseReferences, ref);
      continue;
    }

    if (filters.date < reservation.arrivalDate) {
      counts.upcoming += 1;
      pushUniqueReference(counts.upcomingReferences, ref);
      continue;
    }

    counts.departed += 1;
    pushUniqueReference(counts.departedReferences, ref);
  }

  return counts;
}

async function listExtractedEvents(filters: SummaryScopeFilters): Promise<ExtractedEvent[]> {
  const local = await readCollection<ScopedEvent>("extracted_events");
  return local
    .filter((row) => row.eventDate === filters.date)
    .filter((row) => (filters.clientId ? row.clientId === filters.clientId : true))
    .filter((row) => (filters.hostawayAccountId ? row.hostawayAccountId === filters.hostawayAccountId : true))
    .filter((row) => (filters.propertyId ? row.propertyId === filters.propertyId : true));
}

async function listOperationsLogs(filters: SummaryScopeFilters): Promise<OperationLogRecord[]> {
  const local = await readCollection<OperationLogRecord>("operations_logs");
  return local
    .filter((row) => row.logDate === filters.date)
    .filter((row) => (filters.clientId ? row.clientId === filters.clientId : true))
    .filter((row) => (filters.hostawayAccountId ? row.hostawayAccountId === filters.hostawayAccountId : true))
    .filter((row) => (filters.propertyId ? row.propertyId === filters.propertyId : true));
}

async function listEscalationReasons(filters: SummaryScopeFilters): Promise<string[]> {
  const local = await readCollection<LocalEscalation>("escalations");
  return uniq(
    local
      .filter((row) => row.escalationDate === filters.date && row.status !== "resolved")
      .filter((row) => (filters.clientId ? row.clientId === filters.clientId : true))
      .filter((row) => (filters.hostawayAccountId ? row.hostawayAccountId === filters.hostawayAccountId : true))
      .filter((row) => (filters.propertyId ? row.propertyId === filters.propertyId : true))
      .map((row) => row.reason)
  );
}

async function getDailyMetrics(filters: SummaryScopeFilters): Promise<{
  occupancyPercent: number;
  anr: number;
  checkinsCount: number;
  checkoutsCount: number;
}> {
  const local = await readCollection<LocalDailyMetric>("daily_metrics");
  const rows = local
    .filter((row) => row.metricDate === filters.date)
    .filter((row) => (filters.clientId ? row.clientId === filters.clientId : true))
    .filter((row) => (filters.hostawayAccountId ? row.hostawayAccountId === filters.hostawayAccountId : true))
    .filter((row) => (filters.propertyId ? row.propertyId === filters.propertyId : true));
  if (rows.length === 0) {
    return { occupancyPercent: 0, anr: 0, checkinsCount: 0, checkoutsCount: 0 };
  }

  return {
    occupancyPercent:
      rows.reduce((acc, row) => acc + metricNumber(row, "occupancyPercent", "occupancy_percent"), 0) / rows.length,
    anr: rows.reduce((acc, row) => acc + metricNumber(row, "anr", "anr"), 0) / rows.length,
    checkinsCount: rows.reduce((acc, row) => acc + metricNumber(row, "checkinsCount", "checkins_count"), 0),
    checkoutsCount: rows.reduce((acc, row) => acc + metricNumber(row, "checkoutsCount", "checkouts_count"), 0)
  };
}

function mapSectionItems(events: ExtractedEvent[], logs: OperationLogRecord[]) {
  const unresolvedEvents = events.filter((event) => event.status !== "resolved");
  const unresolvedLogs = logs.filter((log) => log.status !== "resolved");

  const guestIssues = uniq([
    ...unresolvedEvents.filter((event) => GUEST_ISSUE_CATEGORIES.has(event.category)).map((event) => event.shortSummary),
    ...unresolvedLogs.filter((log) => GUEST_ISSUE_CATEGORIES.has(log.category)).map((log) => log.shortNote)
  ]);

  const maintenance = uniq([
    ...unresolvedEvents.filter((event) => MAINTENANCE_CATEGORIES.has(event.category)).map((event) => event.shortSummary),
    ...unresolvedLogs.filter((log) => MAINTENANCE_CATEGORIES.has(log.category)).map((log) => log.shortNote)
  ]);

  const cleaners = uniq([
    ...unresolvedEvents.filter((event) => CLEANER_CATEGORIES.has(event.category)).map((event) => event.shortSummary),
    ...unresolvedLogs.filter((log) => CLEANER_CATEGORIES.has(log.category)).map((log) => log.shortNote)
  ]);

  const reviews = uniq([
    ...events.filter((event) => REVIEW_CATEGORIES.has(event.category)).map((event) => event.shortSummary),
    ...logs.filter((log) => REVIEW_CATEGORIES.has(log.category)).map((log) => log.shortNote)
  ]);

  return { guestIssues, maintenance, cleaners, reviews };
}

export async function generateDailySummary(input: DailySummaryGenerateInput): Promise<DailySummaryRecord> {
  const summaryFilters: SummaryScopeFilters = {
    date: input.date,
    clientId: input.clientId,
    hostawayAccountId: input.hostawayAccountId,
    propertyId: input.propertyId
  };

  const [metrics, events, logs, escalationReasons, conversations] = await Promise.all([
    getDailyMetrics(summaryFilters),
    listExtractedEvents(summaryFilters),
    listOperationsLogs(summaryFilters),
    listEscalationReasons(summaryFilters),
    listConversationsForDate(summaryFilters)
  ]);

  const conversationsTodayCount = conversations.length;
  const conversationJourney = await classifyConversationJourney(summaryFilters, conversations);

  const sectionItems = mapSectionItems(events, logs);
  const guestExperience = computeGuestExperienceInsights(events, logs, conversationsTodayCount, conversationJourney);
  const summaryText = composeSummaryText({
    date: input.date,
    scopeLabel: formatScopeLabel(summaryFilters),
    occupancyPercent: metrics.occupancyPercent,
    anr: metrics.anr,
    checkinsCount: metrics.checkinsCount,
    checkoutsCount: metrics.checkoutsCount,
    guestExperience,
    guestIssues: sectionItems.guestIssues,
    maintenance: sectionItems.maintenance,
    cleaners: sectionItems.cleaners,
    reviews: sectionItems.reviews,
    escalations: escalationReasons,
    includeExecutiveSummary: input.includeExecutiveSummary ?? true
  });

  const now = new Date().toISOString();
  const record: DailySummaryRecord = {
    id: randomUUID(),
    summaryDate: input.date,
    timezone: input.timezone,
    clientId: input.clientId,
    hostawayAccountId: input.hostawayAccountId,
    propertyId: input.propertyId,
    occupancyPercent: Number(metrics.occupancyPercent.toFixed(2)),
    anr: Number(metrics.anr.toFixed(2)),
    checkinsCount: metrics.checkinsCount,
    checkoutsCount: metrics.checkoutsCount,
    generatedSummaryText: summaryText,
    editedSummaryText: undefined,
    generationStatus: "generated",
    reviewedFlag: false,
    exportedFlag: false,
    createdAt: now,
    updatedAt: now
  };

  const local = await readCollection<DailySummaryRecord>("daily_summaries");
  local.push(record);
  await writeCollection("daily_summaries", local);
  return record;
}

export async function listDailySummaryHistory(filters: DailySummaryHistoryFilters): Promise<DailySummaryRecord[]> {
  const local = await readCollection<DailySummaryRecord>("daily_summaries");
  return local
    .filter((row) => (filters.date ? row.summaryDate === filters.date : true))
    .filter((row) => (filters.clientId ? row.clientId === filters.clientId : true))
    .filter((row) => (filters.hostawayAccountId ? row.hostawayAccountId === filters.hostawayAccountId : true))
    .filter((row) => (filters.propertyId ? row.propertyId === filters.propertyId : true))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, filters.limit ?? 60);
}

export async function updateDailySummary(input: DailySummaryUpdateInput): Promise<DailySummaryRecord> {
  const local = await readCollection<DailySummaryRecord>("daily_summaries");
  const idx = local.findIndex((row) => row.id === input.id);
  if (idx < 0) throw new Error("Summary not found");
  const current = local[idx];
  if (!current) throw new Error("Summary not found");

  const updated: DailySummaryRecord = {
    ...current,
    editedSummaryText: input.editedSummaryText,
    reviewedFlag: input.reviewedFlag ?? current.reviewedFlag,
    generationStatus: input.generationStatus ?? current.generationStatus,
    updatedAt: new Date().toISOString()
  };

  local[idx] = updated;
  await writeCollection("daily_summaries", local);
  return updated;
}

export async function exportDailySummaryContent(input: DailySummaryExportInput): Promise<DailySummaryExportResult> {
  const summaries = await listDailySummaryHistory({ limit: 200 });
  const summary = summaries.find((item) => item.id === input.id);
  if (!summary) throw new Error("Summary not found");

  const content = summary.editedSummaryText ?? summary.generatedSummaryText;

  if (input.format === "text") {
    return { format: "text", content };
  }

  if (input.format === "email") {
    return {
      format: "email",
      content: `Subject: Operations Summary - ${summary.summaryDate}\n\n${content}`
    };
  }

  return {
    format: "pdf-ready",
    content: `PDF-READY\n\n${content}`
  };
}

export async function exportDailySummaryToFile(input: DailySummaryExportInput): Promise<DailySummaryExportFileResult> {
  const contentResult = await exportDailySummaryContent(input);
  const extension =
    input.format === "text" ? "txt" : input.format === "email" ? "email.txt" : "pdf-ready.txt";
  const fileName = `operations-summary-${input.id}-${input.format}.${extension}`;
  const targetDir = path.join(app.getPath("documents"), "STR-Operations-Exports");
  await fs.mkdir(targetDir, { recursive: true });
  const filePath = path.join(targetDir, fileName);
  await fs.writeFile(filePath, contentResult.content, "utf8");
  return { format: input.format, filePath };
}
