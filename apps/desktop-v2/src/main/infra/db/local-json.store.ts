import { app } from "electron";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

// ── In-memory TTL cache (2-minute TTL, invalidated on write) ─────────────────
const CACHE_TTL_MS = 2 * 60 * 1000;
const cache = new Map<string, { data: unknown[]; expiresAt: number }>();

export function invalidateCache(name?: string): void {
  if (name) {
    cache.delete(name);
  } else {
    cache.clear();
  }
}

// ── Collection retention limits ───────────────────────────────────────────────
const COLLECTION_LIMITS: Record<string, number> = {
  raw_conversations: 5000,
  extracted_events: 5000,
  escalations: 2000,
  daily_metrics: 365,
  revenue_records: 2000,
  response_rate_records: 365,
  daily_reports: 365,
  weekly_reports: 104,
  monthly_reports: 36,
  sync_logs: 500,
  pipeline_runs: 500
};

function getDataDir(): string {
  const base = app.getPath("userData");
  const dir = path.join(base, "str-ops-v2-data");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

function collectionPath(name: string): string {
  return path.join(getDataDir(), `${name}.json`);
}

export async function readCollection<T>(name: string): Promise<T[]> {
  const hit = cache.get(name);
  if (hit && Date.now() < hit.expiresAt) {
    return hit.data as T[];
  }

  const fp = collectionPath(name);
  if (!existsSync(fp)) {
    cache.set(name, { data: [], expiresAt: Date.now() + CACHE_TTL_MS });
    return [];
  }

  try {
    const raw = readFileSync(fp, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    const data = Array.isArray(parsed) ? (parsed as T[]) : [];
    cache.set(name, { data, expiresAt: Date.now() + CACHE_TTL_MS });
    return data;
  } catch {
    return [];
  }
}

export async function writeCollection<T extends { id?: string }>(
  name: string,
  data: T[]
): Promise<void> {
  const limit = COLLECTION_LIMITS[name] ?? 10000;
  const trimmed = data.length > limit ? data.slice(-limit) : data;

  cache.set(name, { data: trimmed, expiresAt: Date.now() + CACHE_TTL_MS });

  const fp = collectionPath(name);
  writeFileSync(fp, JSON.stringify(trimmed, null, 2), "utf8");
}

/** Upsert by id — adds if not present, replaces if found */
export async function upsertById<T extends { id: string }>(
  name: string,
  item: T
): Promise<void> {
  const all = await readCollection<T>(name);
  const idx = all.findIndex((r) => r.id === item.id);
  if (idx >= 0) {
    all[idx] = item;
  } else {
    all.push(item);
  }
  await writeCollection(name, all);
}

/** Read items filtered to a date range, for performance-sensitive list ops */
export async function readCollectionByDateRange<T extends { date?: string; conversationDate?: string; syncedAt?: string }>(
  name: string,
  dateFrom: string,
  dateTo: string,
  dateKey: keyof T = "date" as keyof T
): Promise<T[]> {
  const all = await readCollection<T>(name);
  return all.filter((item) => {
    const d = item[dateKey] as string | undefined;
    if (!d) return false;
    const day = d.slice(0, 10);
    return day >= dateFrom && day <= dateTo;
  });
}
