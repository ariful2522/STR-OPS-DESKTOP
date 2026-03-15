import { app } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { loadSettings } from "../../application/settings/settings.store";

const DATA_DIR = "local-data";

// Retain recent rows for high-volume collections to keep disk usage predictable
// and avoid slower scans as JSON files grow.
const COLLECTION_MAX_ROWS: Partial<Record<string, number>> = {
  raw_conversations: 5000,
  extracted_events: 10000,
  extraction_runs: 1000,
  ingestion_runs: 1000,
  sync_logs: 1000,
  scheduler_runs: 1000,
  escalations: 3000,
  operations_logs: 5000,
  daily_summaries: 1500
};

const ROLLING_WINDOW_DAYS = 30;

type Dictionary = Record<string, unknown>;

function toDateOnly(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : undefined;
}

function plusDays(dateOnly: string, days: number): string {
  const base = new Date(`${dateOnly}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

function metricScopeKey(item: Dictionary): string {
  const metricDate = toDateOnly(item["metricDate"]) ?? "";
  const clientId = typeof item["clientId"] === "string" ? item["clientId"] : "";
  const hostawayAccountId = typeof item["hostawayAccountId"] === "string" ? item["hostawayAccountId"] : "";
  const propertyId = typeof item["propertyId"] === "string" ? item["propertyId"] : "";
  return `${metricDate}|${clientId}|${hostawayAccountId}|${propertyId}`;
}

function summaryScopeKey(item: Dictionary): string {
  const summaryDate = toDateOnly(item["summaryDate"]) ?? "";
  const clientId = typeof item["clientId"] === "string" ? item["clientId"] : "";
  const hostawayAccountId = typeof item["hostawayAccountId"] === "string" ? item["hostawayAccountId"] : "";
  const propertyId = typeof item["propertyId"] === "string" ? item["propertyId"] : "";
  return `${summaryDate}|${clientId}|${hostawayAccountId}|${propertyId}`;
}

function dedupeCollection<T extends Dictionary>(name: string, items: T[]): T[] {
  if (items.length <= 1) return items;

  if (name === "daily_metrics") {
    const deduped = new Map<string, T>();
    for (const item of items) {
      deduped.set(metricScopeKey(item), item);
    }
    return Array.from(deduped.values());
  }

  if (name === "daily_summaries") {
    const deduped = new Map<string, T>();
    for (const item of items) {
      const key = summaryScopeKey(item);
      const existing = deduped.get(key);
      if (!existing) {
        deduped.set(key, item);
        continue;
      }

      const existingCreatedAt = typeof existing["createdAt"] === "string" ? existing["createdAt"] : "";
      const currentCreatedAt = typeof item["createdAt"] === "string" ? item["createdAt"] : "";
      if (currentCreatedAt >= existingCreatedAt) {
        deduped.set(key, item);
      }
    }
    return Array.from(deduped.values());
  }

  const byId = new Map<string, T>();
  for (const item of items) {
    const id = typeof item["id"] === "string" ? item["id"] : undefined;
    if (!id) return items;
    byId.set(id, item);
  }

  return Array.from(byId.values());
}

function applyRollingWindow<T extends Dictionary>(name: string, items: T[]): T[] {
  if (name !== "daily_metrics" && name !== "daily_summaries") {
    return items;
  }

  const today = new Date().toISOString().slice(0, 10);
  const maxDate = plusDays(today, ROLLING_WINDOW_DAYS);

  return items.filter((item) => {
    const dateField = name === "daily_metrics" ? item["metricDate"] : item["summaryDate"];
    const date = toDateOnly(dateField);
    if (!date) return false;
    return date >= today && date <= maxDate;
  });
}

function normalizeCollection<T extends Dictionary>(name: string, items: T[]): T[] {
  const deduped = dedupeCollection(name, items);
  return applyRollingWindow(name, deduped);
}

let neonClient: NeonQueryFunction<false, false> | null | undefined;
let neonSchemaReady = false;

async function resolveNeonDatabaseUrl(): Promise<string | undefined> {
  const envValue = process.env["NEON_DATABASE_URL"]?.trim();
  if (envValue) return envValue;

  try {
    const settings = await loadSettings();
    const fromSettings = settings.neonDatabaseUrl?.trim();
    return fromSettings && fromSettings.length > 0 ? fromSettings : undefined;
  } catch {
    return undefined;
  }
}

async function getNeonClient(): Promise<NeonQueryFunction<false, false> | null> {
  if (neonClient !== undefined) return neonClient;

  const url = await resolveNeonDatabaseUrl();
  neonClient = url ? neon(url) : null;
  return neonClient;
}

async function ensureNeonSchema(client: NeonQueryFunction<false, false>): Promise<void> {
  if (neonSchemaReady) return;

  await client`
    create table if not exists app_collections (
      name text primary key,
      payload jsonb not null default '[]'::jsonb,
      updated_at timestamptz not null default now()
    )
  `;
  neonSchemaReady = true;
}

async function readCollectionFromNeon<T extends Dictionary>(name: string): Promise<T[] | null> {
  try {
    const client = await getNeonClient();
    if (!client) return null;

    await ensureNeonSchema(client);
    const rows = (await client`select payload from app_collections where name = ${name} limit 1`) as Array<{
      payload: unknown;
    }>;
    if (!rows[0]) return [];

    const payload = rows[0].payload;
    return Array.isArray(payload) ? (payload as T[]) : [];
  } catch {
    return null;
  }
}

async function writeCollectionToNeon<T extends Dictionary>(name: string, items: T[]): Promise<void> {
  const client = await getNeonClient();
  if (!client) return;

  await ensureNeonSchema(client);
  const payload = JSON.stringify(items);
  await client`
    insert into app_collections (name, payload, updated_at)
    values (${name}, ${payload}::jsonb, now())
    on conflict (name)
    do update set payload = excluded.payload, updated_at = now()
  `;
}

function getFilePath(name: string): string {
  return path.join(app.getPath("userData"), DATA_DIR, `${name}.json`);
}

function applyRetention<T extends Dictionary>(name: string, items: T[]): T[] {
  const maxRows = COLLECTION_MAX_ROWS[name];
  if (!maxRows || items.length <= maxRows) return items;
  return items.slice(items.length - maxRows);
}

export async function readCollection<T extends Dictionary>(name: string): Promise<T[]> {
  const remoteRows = await readCollectionFromNeon<T>(name);
  if (remoteRows !== null) {
    return normalizeCollection(name, remoteRows);
  }

  const filePath = getFilePath(name);
  try {
    const text = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(text) as T[];
    return Array.isArray(parsed) ? normalizeCollection(name, parsed) : [];
  } catch {
    return [];
  }
}

export async function writeCollection<T extends Dictionary>(name: string, items: T[]): Promise<void> {
  const normalized = normalizeCollection(name, items);
  const retained = applyRetention(name, normalized);
  const filePath = getFilePath(name);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(retained, null, 2), "utf8");

  // Keep remote state in sync when Neon is configured; ignore failures so local still works offline.
  try {
    await writeCollectionToNeon(name, retained);
  } catch {
    // no-op
  }
}
