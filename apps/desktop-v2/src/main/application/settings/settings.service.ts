import type { AppSettings, AppSettingsInput } from "../../../shared/schemas";
import { setSecret, getSecret, deleteSecret } from "../../infra/security/secret-store";
import {
  loadSettings,
  saveSettings
} from "./settings.store";
import {
  OPENAI_SECRET_KEY,
  hostawayTokenKey,
  getRuntimeSettings,
  clearRuntimeCache
} from "./settings.runtime";
import type { AppSettingsView, ConnectionTestResult, SchedulerStatus } from "../../../shared/ipc";
import { getSchedulerStatus as schedulerGetStatus, runPipelineNow as schedulerRunNow } from "../../scheduler/scheduler.service";
import type { PipelineRunResult } from "../../../shared/ipc";

async function buildView(settings: AppSettings): Promise<AppSettingsView> {
  const hasOpenAiKey = Boolean(await getSecret(OPENAI_SECRET_KEY));
  const tokenStatuses: Record<string, boolean> = {};

  for (const account of settings.hostawayAccounts) {
    const token = await getSecret(hostawayTokenKey(account.id));
    tokenStatuses[account.id] = Boolean(token);
  }

  return { ...settings, hasOpenAiKey, hostawayTokenStatuses: tokenStatuses };
}

export async function getAppSettings(): Promise<AppSettingsView> {
  const settings = await loadSettings();
  return buildView(settings);
}

export async function saveAppSettings(input: AppSettingsInput): Promise<AppSettingsView> {
  const current = await loadSettings();

  // Persist API keys separately in the secret store, remove from persisted settings
  if (input.hostawayAccounts) {
    for (const acc of input.hostawayAccounts) {
      if (acc.token !== undefined) {
        if (acc.token) {
          await setSecret(hostawayTokenKey(acc.id), acc.token);
        } else {
          await deleteSecret(hostawayTokenKey(acc.id));
        }
      }
    }
  }

  if ("openaiApiKey" in input && typeof (input as Record<string, unknown>)["openaiApiKey"] === "string") {
    const key = (input as Record<string, unknown>)["openaiApiKey"] as string;
    if (key) await setSecret(OPENAI_SECRET_KEY, key);
  }

  const stripped = {
    schedulerEnabled: input.schedulerEnabled ?? current.schedulerEnabled,
    reportTime: input.reportTime ?? current.reportTime,
    openaiModel: input.openaiModel ?? current.openaiModel,
    hostawayAccounts: (input.hostawayAccounts ?? current.hostawayAccounts).map((account) => ({
      id: account.id,
      name: account.name,
      apiBaseUrl: account.apiBaseUrl,
      active: account.active
    }))
  } satisfies AppSettings;

  await saveSettings(stripped);
  clearRuntimeCache();

  return buildView(stripped);
}

export async function testConnections(): Promise<ConnectionTestResult[]> {
  const runtime = await getRuntimeSettings(true);
  const results: ConnectionTestResult[] = [];

  // OpenAI
  if (!runtime.openaiApiKey) {
    results.push({ service: "OpenAI", status: "skipped", hint: "No API key configured" });
  } else {
    const t0 = Date.now();
    try {
      const res = await fetch("https://api.openai.com/v1/models", {
        headers: { Authorization: `Bearer ${runtime.openaiApiKey}` }
      });
      if (res.ok) {
        results.push({ service: "OpenAI", status: "ok", latencyMs: Date.now() - t0 });
      } else {
        results.push({
          service: "OpenAI",
          status: "failed",
          hint: `HTTP ${res.status}`,
          latencyMs: Date.now() - t0
        });
      }
    } catch (err) {
      results.push({
        service: "OpenAI",
        status: "failed",
        hint: (err as Error).message
      });
    }
  }

  // Hostaway accounts
  for (const account of runtime.resolvedAccounts.filter((a) => a.active)) {
    if (!account.token) {
      results.push({
        service: `Hostaway / ${account.name}`,
        status: "skipped",
        hint: "No token configured"
      });
      continue;
    }

    const t0 = Date.now();
    const base = account.apiBaseUrl.endsWith("/")
      ? account.apiBaseUrl.slice(0, -1)
      : account.apiBaseUrl;

    try {
      const res = await fetch(`${base}/v1/listings?limit=1`, {
        headers: { Authorization: `Bearer ${account.token}` }
      });

      if (res.ok) {
        results.push({
          service: `Hostaway / ${account.name}`,
          status: "ok",
          latencyMs: Date.now() - t0
        });
      } else if (res.status === 401 || res.status === 403) {
        results.push({
          service: `Hostaway / ${account.name}`,
          status: "failed",
          hint: "Token invalid or expired — regenerate in Hostaway portal",
          latencyMs: Date.now() - t0
        });
      } else if (res.status === 429) {
        results.push({
          service: `Hostaway / ${account.name}`,
          status: "ok",
          hint: "Rate limited (429) — connection ok but quota hit",
          latencyMs: Date.now() - t0
        });
      } else {
        results.push({
          service: `Hostaway / ${account.name}`,
          status: "failed",
          hint: `HTTP ${res.status}`,
          latencyMs: Date.now() - t0
        });
      }
    } catch (err) {
      results.push({
        service: `Hostaway / ${account.name}`,
        status: "failed",
        hint: (err as Error).message
      });
    }
  }

  return results;
}

export { schedulerGetStatus as getSchedulerStatus };

export async function runDailyPipelineNow(input?: { date?: string }): Promise<PipelineRunResult> {
  return schedulerRunNow(input?.date);
}
