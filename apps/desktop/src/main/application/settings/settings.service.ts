import type {
  AppSettingsInput,
  AppSettingsView,
  ConnectionTestResult,
  SchedulerRunNowResult,
  SchedulerStatus
} from "@str-ops/shared-contracts";
import { neon } from "@neondatabase/serverless";
import { loadSettings, saveSettings, type AppSettingsRecord } from "./settings.store";
import {
  deleteSecret,
  getSecret,
  setSecret
} from "../../infra/security/secret-store";
import {
  getRuntimeSettings,
  hostawaySecretKey,
  OPENAI_SECRET_KEY
} from "./settings.runtime";
import {
  getSchedulerStatus as getSchedulerStatusInternal,
  runDailyPipelineNow as runDailyPipelineNowInternal,
  startScheduler,
  stopScheduler
} from "../../scheduler/scheduler.service";

function maskSecret(secret?: string): string | undefined {
  if (!secret) return undefined;
  if (secret.length <= 8) return "********";
  return `${secret.slice(0, 4)}...${secret.slice(-4)}`;
}

function normalizeApiBaseUrl(url: string): string {
  return url.replace(/\/+$/, "");
}

function extractHostawayFailureMessage(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return undefined;
  }

  const row = body as Record<string, unknown>;
  const status = typeof row.status === "string" ? row.status.trim().toLowerCase() : undefined;
  if (status !== "fail") {
    return undefined;
  }

  const direct = [row.message, row.result, row.error];
  for (const value of direct) {
    if (typeof value === "string" && value.trim().length > 0) {
      return value;
    }
  }

  return "Hostaway API returned status=fail";
}

function hostawayStatusHint(status: number): string | undefined {
  if (status === 401 || status === 403) {
    return "Hostaway access denied. Check that this is an OAuth access token (not client secret), has scope=general, belongs to the same account ID, and is not expired.";
  }
  if (status === 429) {
    return "Hostaway rate limit reached. Wait a few seconds and try again.";
  }
  return undefined;
}

function toView(record: AppSettingsRecord): AppSettingsView {
  const hostawayAccounts = record.hostawayAccounts.map((account) => ({
    ...account,
    token: undefined,
    tokenMasked: undefined
  }));

  return {
    ...record,
    openaiApiKey: undefined,
    openaiApiKeyMasked: undefined,
    hostawayAccounts
  };
}

export async function getAppSettings(): Promise<AppSettingsView> {
  const [settings, openaiApiKey] = await Promise.all([loadSettings(), getSecret(OPENAI_SECRET_KEY)]);

  const hostawayAccounts = await Promise.all(
    settings.hostawayAccounts.map(async (account) => ({
      ...account,
      token: undefined,
      tokenMasked: maskSecret(await getSecret(hostawaySecretKey(account.id)))
    }))
  );

  return {
    ...toView(settings),
    openaiApiKeyMasked: maskSecret(openaiApiKey),
    hostawayAccounts
  };
}

export async function saveAppSettings(input: AppSettingsInput): Promise<AppSettingsView> {
  const existing = await loadSettings();
  const incomingAccountIds = new Set(input.hostawayAccounts.map((item) => item.id));

  for (const account of existing.hostawayAccounts) {
    if (!incomingAccountIds.has(account.id)) {
      await deleteSecret(hostawaySecretKey(account.id));
    }
  }

  if (input.openaiApiKey && input.openaiApiKey.trim().length > 0) {
    await setSecret(OPENAI_SECRET_KEY, input.openaiApiKey.trim());
  }

  for (const account of input.hostawayAccounts) {
    if (account.token && account.token.trim().length > 0) {
      await setSecret(hostawaySecretKey(account.id), account.token.trim());
    }
  }

  const merged: AppSettingsRecord = {
    ...existing,
    ...input,
    hostawayAccounts: input.hostawayAccounts.map((incoming) => ({
      id: incoming.id,
      name: incoming.name,
      apiBaseUrl: incoming.apiBaseUrl,
      active: incoming.active
    }))
  };

  await saveSettings(merged);

  if (merged.neonDatabaseUrl) {
    process.env["NEON_DATABASE_URL"] = merged.neonDatabaseUrl;
  }

  const runtime = await getRuntimeSettings();
  if (runtime.openaiApiKey) {
    process.env["OPENAI_API_KEY"] = runtime.openaiApiKey;
  }

  if (merged.schedulerEnabled) {
    await startScheduler();
  } else {
    stopScheduler();
  }

  return getAppSettings();
}

export async function getSchedulerStatus(): Promise<SchedulerStatus> {
  return getSchedulerStatusInternal();
}

export async function runDailyPipelineNow(): Promise<SchedulerRunNowResult> {
  return runDailyPipelineNowInternal();
}

export async function testConnections(): Promise<ConnectionTestResult[]> {
  const settings = await getRuntimeSettings();

  const results: ConnectionTestResult[] = [];

  if (settings.neonDatabaseUrl) {
    try {
      const sql = neon(settings.neonDatabaseUrl);
      await sql`select 1 as ok`;
      results.push({ provider: "neon", ok: true, message: "Connection successful" });
    } catch (error) {
      results.push({ provider: "neon", ok: false, message: (error as Error).message });
    }
  } else {
    results.push({ provider: "neon", ok: false, message: "Missing Neon database URL" });
  }

  if (settings.openaiApiKey) {
    try {
      const response = await fetch("https://api.openai.com/v1/models", {
        headers: { Authorization: `Bearer ${settings.openaiApiKey}` }
      });
      results.push({ provider: "openai", ok: response.ok, message: response.ok ? "Connection successful" : `HTTP ${response.status}` });
    } catch (error) {
      results.push({ provider: "openai", ok: false, message: (error as Error).message });
    }
  } else {
    results.push({ provider: "openai", ok: false, message: "Missing OpenAI API key" });
  }

  for (const account of settings.hostawayAccounts.filter((item) => item.active)) {
    if (!account.token) {
      results.push({ provider: `hostaway:${account.name}`, ok: false, message: "Missing token" });
      continue;
    }
    try {
      const response = await fetch(`${normalizeApiBaseUrl(account.apiBaseUrl)}/v1/users`, {
        headers: { Authorization: `Bearer ${account.token}` }
      });
      let ok = response.ok;
      let message = response.ok ? "Connection successful" : `HTTP ${response.status}`;

      try {
        const body = (await response.json()) as unknown;
        const failMessage = extractHostawayFailureMessage(body);
        if (failMessage) {
          ok = false;
          message = failMessage;
        }
      } catch {
        // Fallback for non-JSON responses.
        try {
          const bodyText = await response.text();
          if (bodyText.trim().length > 0) {
            message = `${message}: ${bodyText.slice(0, 200)}`;
          }
        } catch {
          // Ignore response body parsing errors.
        }
      }

      if (!ok) {
        const hint = hostawayStatusHint(response.status);
        if (hint) {
          message = `${message}. ${hint}`;
        }
      }

      results.push({
        provider: `hostaway:${account.name}`,
        ok,
        message
      });
    } catch (error) {
      results.push({ provider: `hostaway:${account.name}`, ok: false, message: (error as Error).message });
    }
  }

  return results;
}
