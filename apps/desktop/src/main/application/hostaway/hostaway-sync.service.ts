import { randomUUID } from "node:crypto";
import type { HostawaySyncInput, HostawaySyncLog, HostawaySyncListFilters } from "@str-ops/shared-contracts";
import { readCollection, writeCollection } from "../../infra/db/local-json.store";
import { getRuntimeSettings } from "../settings/settings.runtime";

type HostawayReservation = {
  checkInDate?: string;
  checkOutDate?: string;
  arrivalDate?: string;
  departureDate?: string;
  status?: string;
  totalPrice?: number;
  nights?: number;
  avgNightlyRate?: number;
};

const BLOCKING_RESERVATION_STATUSES = new Set([
  "new",
  "modified",
  "ownerstay",
  "pending",
  "awaitingpayment",
  "awaitingguestverification",
  "unconfirmed"
]);

type HostawaySyncLogLike = {
  hostawayAccountId?: string;
  syncType: HostawaySyncLog["syncType"];
  syncDate: string;
  status: HostawaySyncLog["status"];
  createdAt: string;
  metadata?: HostawaySyncLog["metadata"];
};

type HostawayCollectionResult = {
  items: unknown[];
  attempts: number;
};

type HostawayPageResult = {
  items: unknown[];
  attempts: number;
  body: unknown;
};

const MAX_FETCH_ATTEMPTS = 4;
const INITIAL_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 5_000;
const HOSTAWAY_PAGE_LIMIT = 500;
const MAX_COLLECTION_PAGES = 50;
const DUPLICATE_WINDOW_MS = 15 * 60 * 1000;
const syncRunLocks = new Set<string>();

async function appendLocalSyncLog(log: HostawaySyncLog): Promise<void> {
  const logs = await readCollection<HostawaySyncLog>("sync_logs");
  logs.push(log);
  await writeCollection("sync_logs", logs);
}

async function upsertLocalDailyMetrics(params: {
  syncDate: string;
  hostawayAccountId?: string;
  occupancyPercent: number;
  anr: number;
  checkinsCount: number;
  checkoutsCount: number;
}): Promise<void> {
  const rows = await readCollection<{
    metricDate: string;
    clientId?: string;
    hostawayAccountId?: string;
    propertyId?: string;
    occupancyPercent: number;
    anr: number;
    checkinsCount: number;
    checkoutsCount: number;
  }>("daily_metrics");

  const idx = rows.findIndex(
    (row) => row.metricDate === params.syncDate && row.hostawayAccountId === params.hostawayAccountId && !row.propertyId
  );

  const next = {
    metricDate: params.syncDate,
    hostawayAccountId: params.hostawayAccountId,
    occupancyPercent: params.occupancyPercent,
    anr: params.anr,
    checkinsCount: params.checkinsCount,
    checkoutsCount: params.checkoutsCount
  };

  if (idx >= 0) {
    rows[idx] = { ...rows[idx], ...next };
  } else {
    rows.push(next);
  }

  await writeCollection("daily_metrics", rows);
}

class HttpStatusError extends Error {
  readonly retryable: boolean;

  constructor(message: string, retryable: boolean) {
    super(message);
    this.retryable = retryable;
  }
}

function isoNow(): string {
  return new Date().toISOString();
}

function toObject(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function toStringValue(value: unknown): string | undefined {
  if (typeof value === "string") {
    const next = value.trim();
    return next.length > 0 ? next : undefined;
  }
  return undefined;
}

function toNumberValue(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function pickString(source: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = toStringValue(source[key]);
    if (value) return value;
  }
  return undefined;
}

function pickNumber(source: Record<string, unknown>, keys: string[]): number | undefined {
  for (const key of keys) {
    const value = toNumberValue(source[key]);
    if (typeof value === "number") return value;
  }
  return undefined;
}

function extractCollectionFromBody(body: unknown): unknown[] {
  if (Array.isArray(body)) {
    return body;
  }

  const top = toObject(body);
  if (!top) {
    return [];
  }

  const firstLevelCandidates = [
    top.data,
    top.result,
    top.results,
    top.items,
    top.reservations,
    top.reviews,
    top.listings
  ];

  for (const candidate of firstLevelCandidates) {
    if (Array.isArray(candidate)) {
      return candidate;
    }

    const nested = toObject(candidate);
    if (!nested) {
      continue;
    }

    const secondLevelCandidates = [nested.data, nested.result, nested.results, nested.items];
    for (const inner of secondLevelCandidates) {
      if (Array.isArray(inner)) {
        return inner;
      }
    }
  }

  return [];
}

function extractHostawayFailureMessage(body: unknown): string | undefined {
  const top = toObject(body);
  if (!top) return undefined;

  const status = toStringValue(top.status)?.toLowerCase();
  if (status !== "fail") {
    return undefined;
  }

  const direct = [top.message, top.result, top.error];
  for (const candidate of direct) {
    const value = toStringValue(candidate);
    if (value) {
      return value;
    }
  }

  const nestedResult = toObject(top.result);
  if (nestedResult) {
    const nested = [nestedResult.message, nestedResult.error, nestedResult.result];
    for (const candidate of nested) {
      const value = toStringValue(candidate);
      if (value) {
        return value;
      }
    }
  }

  return "Hostaway API returned status=fail";
}

function normalizeApiBaseUrl(url: string): string {
  return url.replace(/\/+$/, "");
}

function normalizeEndpoint(endpoint: string): string {
  return endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
}

function setQueryParam(endpoint: string, key: string, value: string): string {
  const [pathPartRaw, queryPart] = endpoint.split("?", 2);
  const pathPart = pathPartRaw ?? endpoint;
  const params = new URLSearchParams(queryPart ?? "");
  params.set(key, value);
  const query = params.toString();
  return query.length > 0 ? `${pathPart}?${query}` : pathPart;
}

function parsePaginationState(
  body: unknown,
  pageItemsCount: number,
  currentOffset: number,
  pageLimit: number
): { hasMore: boolean; nextOffset: number } {
  const top = toObject(body);
  if (!top) {
    return {
      hasMore: pageItemsCount >= pageLimit,
      nextOffset: currentOffset + pageLimit
    };
  }

  const count = toNumberValue(top.count);
  const offset = toNumberValue(top.offset) ?? currentOffset;
  const limit = toNumberValue(top.limit) ?? pageLimit;
  const page = toNumberValue(top.page);
  const totalPages = toNumberValue(top.totalPages);

  if (typeof page === "number" && typeof totalPages === "number" && totalPages > 0) {
    const hasMore = page < totalPages;
    return {
      hasMore,
      nextOffset: offset + limit
    };
  }

  if (typeof count === "number") {
    const hasMore = offset + pageItemsCount < count;
    return {
      hasMore,
      nextOffset: offset + limit
    };
  }

  return {
    hasMore: pageItemsCount >= limit,
    nextOffset: offset + limit
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(seconds * 1000, MAX_BACKOFF_MS);
  }
  return undefined;
}

function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 425 || status === 429 || (status >= 500 && status <= 599);
}

async function fetchHostawayCollectionWithRetry(
  account: { apiBaseUrl: string; token: string },
  endpoint: string
): Promise<HostawayCollectionResult> {
  const pageLimit = HOSTAWAY_PAGE_LIMIT;
  let offset = 0;
  let attempts = 1;
  let pageCount = 0;
  const allItems: unknown[] = [];

  while (pageCount < MAX_COLLECTION_PAGES) {
    const pagedEndpoint = setQueryParam(setQueryParam(endpoint, "limit", String(pageLimit)), "offset", String(offset));
    const page = await fetchHostawayPageWithRetry(account, pagedEndpoint);
    attempts = Math.max(attempts, page.attempts);
    allItems.push(...page.items);
    pageCount += 1;

    const state = parsePaginationState(page.body, page.items.length, offset, pageLimit);
    if (!state.hasMore) {
      break;
    }

    if (state.nextOffset <= offset) {
      break;
    }

    offset = state.nextOffset;
  }

  return {
    items: allItems,
    attempts
  };
}

async function fetchHostawayPageWithRetry(
  account: { apiBaseUrl: string; token: string },
  endpoint: string
): Promise<HostawayPageResult> {
  const targetUrl = `${normalizeApiBaseUrl(account.apiBaseUrl)}${normalizeEndpoint(endpoint)}`;
  let lastErrorMessage = `Hostaway ${endpoint} failed`;

  for (let attempt = 1; attempt <= MAX_FETCH_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(targetUrl, {
        headers: {
          Authorization: `Bearer ${account.token}`,
          "Content-Type": "application/json"
        }
      });

      if (response.ok) {
        const body = (await response.json()) as unknown;
        const failureMessage = extractHostawayFailureMessage(body);
        if (failureMessage) {
          throw new HttpStatusError(`Hostaway ${endpoint} failed: ${failureMessage}`, false);
        }
        return {
          items: extractCollectionFromBody(body),
          attempts: attempt,
          body
        };
      }

      const retryable = isRetryableHttpStatus(response.status);
      lastErrorMessage = `Hostaway ${endpoint} failed with HTTP ${response.status}`;
      if (!retryable || attempt === MAX_FETCH_ATTEMPTS) {
        throw new HttpStatusError(lastErrorMessage, retryable);
      }

      const retryAfterMs = parseRetryAfterMs(response.headers.get("Retry-After"));
      const jitterMs = Math.floor(Math.random() * 150);
      const backoffMs = retryAfterMs ?? Math.min(INITIAL_BACKOFF_MS * 2 ** (attempt - 1), MAX_BACKOFF_MS) + jitterMs;
      await sleep(backoffMs);
    } catch (error) {
      if (error instanceof HttpStatusError && !error.retryable) {
        throw error;
      }

      const message = (error as Error).message || String(error);
      lastErrorMessage = message;
      const isLastAttempt = attempt === MAX_FETCH_ATTEMPTS;
      if (isLastAttempt) {
        throw new Error(`Hostaway ${endpoint} failed after ${MAX_FETCH_ATTEMPTS} attempts: ${message}`);
      }

      const backoffMs = Math.min(INITIAL_BACKOFF_MS * 2 ** (attempt - 1), MAX_BACKOFF_MS) + Math.floor(Math.random() * 150);
      await sleep(backoffMs);
    }
  }

  throw new Error(lastErrorMessage);
}

function normalizeReservation(value: unknown): HostawayReservation | null {
  const row = toObject(value);
  if (!row) return null;

  const pricing = toObject(row.pricing) ?? toObject(row.financials) ?? {};

  const checkInDate = pickString(row, ["checkInDate", "checkinDate", "check_in_date", "check_in", "arrivalDate", "arrival_date", "arrival"]);
  const checkOutDate = pickString(row, [
    "checkOutDate",
    "checkoutDate",
    "check_out_date",
    "check_out",
    "departureDate",
    "departure_date",
    "departure"
  ]);

  const totalPrice =
    pickNumber(row, ["totalPrice", "total_price", "price", "amount", "reservationTotal"]) ??
    pickNumber(pricing, ["totalPrice", "total_price", "price", "amount"]);

  const nights =
    pickNumber(row, ["nights", "night_count", "numberOfNights", "lengthOfStay"]) ??
    pickNumber(pricing, ["nights", "night_count", "numberOfNights"]);

  const avgNightlyRate =
    pickNumber(row, ["avgNightlyRate", "avg_nightly_rate", "averageNightlyRate", "nightlyRate", "nightly_rate"]) ??
    pickNumber(pricing, ["avgNightlyRate", "avg_nightly_rate", "nightlyRate", "nightly_rate"]);

  const status = pickString(row, ["status", "reservationStatus"]);

  return {
    checkInDate,
    checkOutDate,
    arrivalDate: checkInDate,
    departureDate: checkOutDate,
    status,
    totalPrice,
    nights,
    avgNightlyRate
  };
}

function normalizeReservations(values: unknown[]): HostawayReservation[] {
  return values
    .map((item) => normalizeReservation(item))
    .filter((item): item is HostawayReservation => Boolean(item));
}

async function hasRecentSuccessfulSync(input: {
  hostawayAccountId: string;
  syncType: HostawaySyncLog["syncType"];
  syncDate: string;
}): Promise<boolean> {
  const nowMs = Date.now();

  const localLogs = await readCollection<HostawaySyncLogLike>("sync_logs");
  return localLogs.some((row) => {
    if (row.hostawayAccountId !== input.hostawayAccountId) return false;
    if (row.syncType !== input.syncType) return false;
    if (row.syncDate !== input.syncDate) return false;
    if (row.status !== "success" && row.status !== "partial_success") return false;
    const createdAtMs = Date.parse(row.createdAt);
    return Number.isFinite(createdAtMs) && nowMs - createdAtMs <= DUPLICATE_WINDOW_MS;
  });
}

function deriveDailyMetrics(syncDate: string, reservations: HostawayReservation[], propertiesCount: number): {
  occupancyPercent: number;
  anr: number;
  checkinsCount: number;
  checkoutsCount: number;
} {
  const dateOnly = (value?: string): string | undefined => {
    if (!value || value.length < 10) return undefined;
    return value.slice(0, 10);
  };

  const isBlockingReservation = (row: HostawayReservation): boolean => {
    const status = row.status?.trim().toLowerCase();
    if (!status) return true;
    return BLOCKING_RESERVATION_STATUSES.has(status);
  };

  const blockingReservations = reservations.filter(isBlockingReservation);

  const checkinsCount = blockingReservations.filter((row) => dateOnly(row.checkInDate ?? row.arrivalDate) === syncDate).length;
  const checkoutsCount = blockingReservations.filter((row) => dateOnly(row.checkOutDate ?? row.departureDate) === syncDate).length;

  const occupiedCount = blockingReservations.filter((row) => {
    const arrival = dateOnly(row.checkInDate ?? row.arrivalDate);
    const departure = dateOnly(row.checkOutDate ?? row.departureDate);
    if (!arrival || !departure) return false;
    return arrival <= syncDate && syncDate < departure;
  }).length;

  const nightlyRates = blockingReservations
    .map((row) => {
      if (typeof row.avgNightlyRate === "number") return row.avgNightlyRate;
      if (typeof row.totalPrice === "number" && typeof row.nights === "number" && row.nights > 0) {
        return row.totalPrice / row.nights;
      }
      return null;
    })
    .filter((value): value is number => value !== null);

  const anr = nightlyRates.length ? nightlyRates.reduce((acc, n) => acc + n, 0) / nightlyRates.length : 0;
  const occupancyPercent = propertiesCount > 0 ? Math.min(100, (occupiedCount / propertiesCount) * 100) : 0;

  return {
    occupancyPercent: Number(occupancyPercent.toFixed(2)),
    anr: Number(anr.toFixed(2)),
    checkinsCount,
    checkoutsCount
  };
}

async function persistSyncLog(log: HostawaySyncLog): Promise<void> {
  await appendLocalSyncLog(log);
}

async function persistDailyMetrics(params: {
  syncDate: string;
  hostawayAccountId?: string;
  occupancyPercent: number;
  anr: number;
  checkinsCount: number;
  checkoutsCount: number;
}): Promise<void> {
  await upsertLocalDailyMetrics(params);
}

export async function runHostawaySync(input: HostawaySyncInput): Promise<{ logs: HostawaySyncLog[] }> {
  const settings = await getRuntimeSettings();
  const activeAccounts = settings.hostawayAccounts.filter(
    (account) => account.active && account.token && (!input.hostawayAccountId || account.id === input.hostawayAccountId)
  );

  if (activeAccounts.length === 0) {
    return { logs: [] };
  }

  const logs: HostawaySyncLog[] = [];

  for (const account of activeAccounts) {
    const token = account.token;
    if (!token) {
      continue;
    }

    const authAccount = {
      apiBaseUrl: account.apiBaseUrl,
      token
    };

    const createdAt = isoNow();
    let status: HostawaySyncLog["status"] = "success";
    let recordsFetched = 0;
    let recordsUpserted = 0;
    let recordsFailed = 0;
    let message: string | undefined;
    let retryAttempts = 1;
    const lockKey = `${account.id}|${input.syncType}|${input.syncDate}`;
    const executionId = randomUUID();

    if (syncRunLocks.has(lockKey)) {
      const duplicateLog: HostawaySyncLog = {
        id: randomUUID(),
        hostawayAccountId: account.id,
        hostawayAccountName: account.name,
        syncType: input.syncType,
        syncDate: input.syncDate,
        status: "partial_success",
        recordsFetched: 0,
        recordsUpserted: 0,
        recordsFailed: 0,
        message: "Skipped duplicate sync request: an identical sync is already running",
        metadata: {
          hostawayAccountName: account.name,
          duplicateSkipped: true,
          skipReason: "in_flight_duplicate",
          forceRun: Boolean(input.force),
          retryAttempts,
          executionId,
          executionKey: lockKey
        },
        createdAt,
        finishedAt: isoNow()
      };
      await persistSyncLog(duplicateLog);
      logs.push(duplicateLog);
      continue;
    }

    if (!input.force) {
      const duplicateWithinWindow = await hasRecentSuccessfulSync({
        hostawayAccountId: account.id,
        syncType: input.syncType,
        syncDate: input.syncDate
      });
      if (duplicateWithinWindow) {
        const duplicateLog: HostawaySyncLog = {
          id: randomUUID(),
          hostawayAccountId: account.id,
          hostawayAccountName: account.name,
          syncType: input.syncType,
          syncDate: input.syncDate,
          status: "partial_success",
          recordsFetched: 0,
          recordsUpserted: 0,
          recordsFailed: 0,
          message: "Skipped duplicate sync request: a successful sync completed recently",
          metadata: {
            hostawayAccountName: account.name,
            duplicateSkipped: true,
            skipReason: "recent_success_duplicate",
            forceRun: false,
            retryAttempts,
            executionId,
            executionKey: lockKey
          },
          createdAt,
          finishedAt: isoNow()
        };
        await persistSyncLog(duplicateLog);
        logs.push(duplicateLog);
        continue;
      }
    }

    syncRunLocks.add(lockKey);

    try {
      const reservations =
        input.syncType === "full" || input.syncType === "reservations"
          ? await fetchHostawayCollectionWithRetry(authAccount, "/v1/reservations")
          : { items: [], attempts: 1 };
      const reviews =
        input.syncType === "full" || input.syncType === "reviews"
          ? await fetchHostawayCollectionWithRetry(authAccount, "/v1/reviews")
          : { items: [], attempts: 1 };
      const properties =
        input.syncType === "full" || input.syncType === "properties"
          ? await fetchHostawayCollectionWithRetry(authAccount, "/v1/listings")
          : { items: [], attempts: 1 };

      const reservationsItems = normalizeReservations(reservations.items);
      const reviewsItems = reviews.items;
      const propertiesItems = properties.items;

      retryAttempts = Math.max(1, reservations.attempts, reviews.attempts, properties.attempts);

      recordsFetched = reservationsItems.length + reviewsItems.length + propertiesItems.length;
      recordsUpserted = recordsFetched;

      if (reservationsItems.length > 0 || propertiesItems.length > 0) {
        const metrics = deriveDailyMetrics(input.syncDate, reservationsItems, Math.max(1, propertiesItems.length));
        await persistDailyMetrics({
          syncDate: input.syncDate,
          hostawayAccountId: account.id,
          occupancyPercent: metrics.occupancyPercent,
          anr: metrics.anr,
          checkinsCount: metrics.checkinsCount,
          checkoutsCount: metrics.checkoutsCount
        });
      }
    } catch (error) {
      status = "failed";
      recordsFailed = 1;
      message = (error as Error).message;
    } finally {
      syncRunLocks.delete(lockKey);
    }

    const log: HostawaySyncLog = {
      id: randomUUID(),
      hostawayAccountId: account.id,
      hostawayAccountName: account.name,
      syncType: input.syncType,
      syncDate: input.syncDate,
      status,
      recordsFetched,
      recordsUpserted,
      recordsFailed,
      message,
      metadata: {
        hostawayAccountName: account.name,
        duplicateSkipped: false,
        forceRun: Boolean(input.force),
        retryAttempts,
        executionId,
        executionKey: lockKey
      },
      createdAt,
      finishedAt: isoNow()
    };

    await persistSyncLog(log);
    logs.push(log);
  }

  return { logs };
}

export async function listHostawaySyncLogs(filters: HostawaySyncListFilters): Promise<HostawaySyncLog[]> {
  const rows = await readCollection<HostawaySyncLog>("sync_logs");
  return rows
    .filter((row) => (filters.syncDate ? row.syncDate === filters.syncDate : true))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, filters.limit ?? 50);
}
