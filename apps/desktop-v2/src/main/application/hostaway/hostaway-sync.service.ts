import { randomUUID } from "node:crypto";
import { DateTime } from "luxon";
import { readCollection, writeCollection } from "../../infra/db/local-json.store";
import { getRuntimeSettings } from "../settings/settings.runtime";
import type { DailyMetrics, SyncLog, RevenueRecord } from "../../../shared/schemas";

const TZ = "Europe/London";
const LOCK_WINDOW_MS = 15 * 60 * 1000;
const inFlight = new Set<string>();

// ── Helpers ───────────────────────────────────────────────────────────────────
function normalizeBase(url: string): string {
  return url.endsWith("/") ? url.slice(0, -1) : url;
}

function toObj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function pickStr(src: Record<string, unknown>, keys: string[]): string | undefined {
  for (const k of keys) {
    const v = src[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return undefined;
}

function toNum(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    const n = parseFloat(v);
    return isNaN(n) ? 0 : n;
  }
  return 0;
}

function toDateStr(v: unknown): string | undefined {
  if (typeof v !== "string" || v.length < 10) return undefined;
  return v.slice(0, 10);
}

function nightsBetween(arrival: string, departure: string): number {
  const a = DateTime.fromISO(arrival, { zone: TZ });
  const d = DateTime.fromISO(departure, { zone: TZ });
  if (!a.isValid || !d.isValid) return 0;
  return Math.max(0, Math.round(d.diff(a, "days").days));
}

// ── API client ────────────────────────────────────────────────────────────────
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

    let resp: Response;
    try {
      resp = await fetch(url, {
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }
      });
    } catch (err) {
      throw new Error(`Network error fetching ${endpoint}: ${(err as Error).message}`);
    }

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

// ── Revenue extraction ────────────────────────────────────────────────────────
function extractRevenue(res: Record<string, unknown>, accountId: string): RevenueRecord | null {
  const reservationId = pickStr(res, ["id", "reservationId", "reservation_id", "reservationMapId"]);
  if (!reservationId) return null;

  const arrival = toDateStr(res["arrivalDate"] ?? res["checkInDate"] ?? res["arrival_date"]);
  const departure = toDateStr(res["departureDate"] ?? res["checkOutDate"] ?? res["departure_date"]);
  if (!arrival || !departure) return null;

  const nights = toNum(res["nights"]) || nightsBetween(arrival, departure);
  if (nights <= 0) return null;

  const listingId = pickStr(res, ["listingMapId", "listingId", "listing_id", "listing_map_id"]);
  if (!listingId) return null;

  const totalPrice = toNum(res["totalPrice"] ?? res["total_price"] ?? res["price"] ?? 0);
  const nightlyRate = nights > 0 ? totalPrice / nights : 0;
  const currency = pickStr(res, ["currency", "currencyCode"]) ?? "GBP";
  const status = pickStr(res, ["status", "bookingStatus"]) ?? "confirmed";

  return {
    id: randomUUID(),
    date: arrival,
    hostawayAccountId: accountId,
    reservationId,
    listingId,
    listingName: pickStr(res, ["listingName", "listing_name", "unitName"]),
    totalPrice,
    currency,
    nights,
    nightlyRate,
    status,
    createdAt: new Date().toISOString()
  };
}

// ── Derive daily metrics ───────────────────────────────────────────────────────
function deriveDailyMetrics(
  date: string,
  accountId: string,
  reservations: Record<string, unknown>[]
): DailyMetrics {
  const confirmed = reservations.filter((r) => {
    const s = pickStr(r, ["status", "bookingStatus"])?.toLowerCase() ?? "";
    return s !== "cancelled" && s !== "inquiry" && s !== "declined";
  });

  const listingIds = new Set<string>(
    confirmed
      .map((r) => pickStr(r, ["listingMapId", "listingId", "listing_id"]))
      .filter((id): id is string => Boolean(id))
  );

  const allListingIds = new Set<string>(
    reservations
      .map((r) => pickStr(r, ["listingMapId", "listingId", "listing_id"]))
      .filter((id): id is string => Boolean(id))
  );

  const checkIns = confirmed.filter(
    (r) => toDateStr(r["arrivalDate"] ?? r["checkInDate"]) === date
  ).length;

  const checkOuts = confirmed.filter(
    (r) => toDateStr(r["departureDate"] ?? r["checkOutDate"]) === date
  ).length;

  // Revenue = nightly rates for reservations active on this date
  let revenue = 0;
  let nightlyRateSum = 0;
  let nightlyRateCount = 0;

  for (const r of confirmed) {
    const arrival = toDateStr(r["arrivalDate"] ?? r["checkInDate"]);
    const departure = toDateStr(r["departureDate"] ?? r["checkOutDate"]);
    if (!arrival || !departure) continue;
    if (arrival <= date && date < departure) {
      const nights = toNum(r["nights"]) || nightsBetween(arrival, departure);
      const total = toNum(r["totalPrice"] ?? r["total_price"] ?? 0);
      const nightly = nights > 0 ? total / nights : 0;
      revenue += nightly;
      nightlyRateSum += nightly;
      nightlyRateCount++;
    }
  }

  const anr = nightlyRateCount > 0 ? nightlyRateSum / nightlyRateCount : 0;
  const totalListings = allListingIds.size || 1;
  const occupiedListings = listingIds.size;
  const currency =
    confirmed[0]
      ? pickStr(confirmed[0] as Record<string, unknown>, ["currency", "currencyCode"]) ?? "GBP"
      : "GBP";

  return {
    id: randomUUID(),
    date,
    hostawayAccountId: accountId,
    totalListings,
    occupiedListings,
    occupancyRate: Math.round((occupiedListings / totalListings) * 100 * 10) / 10,
    checkIns,
    checkOuts,
    revenue: Math.round(revenue * 100) / 100,
    anr: Math.round(anr * 100) / 100,
    currency,
    syncedAt: new Date().toISOString()
  };
}

// ── Public: run sync ──────────────────────────────────────────────────────────
export type SyncInput = {
  syncDate?: string;
  hostawayAccountId?: string;
  force?: boolean;
};

export async function runHostawaySync(input: SyncInput = {}): Promise<SyncLog[]> {
  const settings = await getRuntimeSettings();
  const date = input.syncDate ?? new Date().toISOString().slice(0, 10);

  const accounts = settings.resolvedAccounts.filter(
    (a) =>
      a.active &&
      a.token &&
      (!input.hostawayAccountId || a.id === input.hostawayAccountId)
  );

  const logs: SyncLog[] = [];

  for (const account of accounts) {
    const lockKey = `${account.id}:${date}`;

    // Dedup: skip if recently synced (unless forced)
    if (!input.force) {
      const existing = await readCollection<SyncLog>("sync_logs");
      const recent = existing.find(
        (l) =>
          l.accountId === account.id &&
          l.syncDate === date &&
          l.status === "success" &&
          Date.now() - new Date(l.syncedAt).getTime() < LOCK_WINDOW_MS
      );
      if (recent) {
        logs.push(recent);
        continue;
      }
    }

    if (inFlight.has(lockKey)) continue;
    inFlight.add(lockKey);

    const t0 = Date.now();
    const base = normalizeBase(account.apiBaseUrl);
    const token = account.token!;

    try {
      // Parallel fetch: reservations, listings
      const [reservations, listings] = await Promise.all([
        fetchPaged(base, `/v1/reservations?arrivalDate=${date}&departureDate=${date}`, token).catch(
          () => fetchPaged(base, "/v1/reservations", token, 5)
        ),
        fetchPaged(base, "/v1/listings", token, 3)
      ]);

      const resObjects = reservations.map((r) => toObj(r)).filter((r): r is Record<string, unknown> => r !== null);

      // Derive and save daily metrics
      const metrics = deriveDailyMetrics(date, account.id, resObjects);
      const allMetrics = await readCollection<DailyMetrics>("daily_metrics");
      const filteredMetrics = allMetrics.filter(
        (m) => !(m.date === date && m.hostawayAccountId === account.id)
      );
      filteredMetrics.push(metrics);
      await writeCollection("daily_metrics", filteredMetrics);

      // Derive and save revenue records (for this sync date's active reservations)
      const revenueRecs: RevenueRecord[] = resObjects
        .map((r) => extractRevenue(r, account.id))
        .filter((r): r is RevenueRecord => r !== null);

      if (revenueRecs.length > 0) {
        const allRevenue = await readCollection<RevenueRecord>("revenue_records");
        const existingIds = new Set(allRevenue.map((r) => `${r.hostawayAccountId}:${r.reservationId}`));
        const newRecs = revenueRecs.filter(
          (r) => !existingIds.has(`${r.hostawayAccountId}:${r.reservationId}`)
        );
        await writeCollection("revenue_records", [...allRevenue, ...newRecs]);
      }

      const log: SyncLog = {
        id: randomUUID(),
        accountId: account.id,
        syncDate: date,
        status: "success",
        reservationsFetched: reservations.length,
        listingsFetched: listings.length,
        reviewsFetched: 0,
        durationMs: Date.now() - t0,
        syncedAt: new Date().toISOString()
      };

      const allLogs = await readCollection<SyncLog>("sync_logs");
      await writeCollection("sync_logs", [...allLogs, log]);
      logs.push(log);
    } catch (err) {
      const log: SyncLog = {
        id: randomUUID(),
        accountId: account.id,
        syncDate: date,
        status: "failed",
        reservationsFetched: 0,
        listingsFetched: 0,
        reviewsFetched: 0,
        durationMs: Date.now() - t0,
        error: (err as Error).message,
        syncedAt: new Date().toISOString()
      };
      const allLogs = await readCollection<SyncLog>("sync_logs");
      await writeCollection("sync_logs", [...allLogs, log]);
      logs.push(log);
    } finally {
      inFlight.delete(lockKey);
    }
  }

  return logs;
}

export async function getLastSyncLog(): Promise<SyncLog | undefined> {
  const all = await readCollection<SyncLog>("sync_logs");
  return all.length > 0 ? all[all.length - 1] : undefined;
}
