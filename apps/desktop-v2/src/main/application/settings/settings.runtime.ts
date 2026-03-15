import { getSecret } from "../../infra/security/secret-store";
import { loadSettings } from "./settings.store";
import type { AppSettings } from "../../../shared/schemas";

export const OPENAI_SECRET_KEY = "openai_api_key_v2";

export function hostawayTokenKey(accountId: string): string {
  return `hostaway_token_v2_${accountId}`;
}

export type RuntimeSettings = AppSettings & {
  openaiApiKey?: string;
  resolvedAccounts: Array<AppSettings["hostawayAccounts"][number] & { token?: string }>;
};

let _cached: RuntimeSettings | null = null;
let _cachedAt = 0;
const RUNTIME_CACHE_MS = 30_000;

export async function getRuntimeSettings(force = false): Promise<RuntimeSettings> {
  if (!force && _cached && Date.now() - _cachedAt < RUNTIME_CACHE_MS) {
    return _cached;
  }

  const base = await loadSettings();
  const openaiApiKey = await getSecret(OPENAI_SECRET_KEY);

  const resolvedAccounts = await Promise.all(
    base.hostawayAccounts.map(async (account) => ({
      ...account,
      token: await getSecret(hostawayTokenKey(account.id))
    }))
  );

  _cached = { ...base, openaiApiKey, resolvedAccounts };
  _cachedAt = Date.now();
  return _cached;
}

export function clearRuntimeCache(): void {
  _cached = null;
}
