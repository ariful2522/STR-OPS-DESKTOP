import { getSecret } from "../../infra/security/secret-store";
import { loadSettings, type AppSettingsRecord } from "./settings.store";

export const OPENAI_SECRET_KEY = "openai_api_key";

export function hostawaySecretKey(accountId: string): string {
  return `hostaway_token_${accountId}`;
}

export type RuntimeHostawayAccount = AppSettingsRecord["hostawayAccounts"][number] & {
  token?: string;
};

export type RuntimeSettings = Omit<AppSettingsRecord, "hostawayAccounts"> & {
  openaiApiKey?: string;
  neonDatabaseUrl?: string;
  hostawayAccounts: RuntimeHostawayAccount[];
};

export async function getRuntimeSettings(): Promise<RuntimeSettings> {
  const base = await loadSettings();
  const openaiApiKey = await getSecret(OPENAI_SECRET_KEY);

  const hostawayAccounts = await Promise.all(
    base.hostawayAccounts.map(async (account) => ({
      ...account,
      token: await getSecret(hostawaySecretKey(account.id))
    }))
  );

  return {
    ...base,
    neonDatabaseUrl: base.neonDatabaseUrl ?? process.env["NEON_DATABASE_URL"],
    openaiApiKey,
    hostawayAccounts
  };
}
