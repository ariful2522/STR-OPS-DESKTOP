import { app } from "electron";
import fs from "node:fs/promises";
import path from "node:path";

export type AppSettingsRecord = {
  neonDatabaseUrl?: string;
  schedulerEnabled: boolean;
  defaultTimezone: string;
  reportSendTime: string;
  recipients: string[];
  summaryPreferences: {
    includeReviews: boolean;
    includeEscalationsOnlyWhenOpen: boolean;
  };
  escalationPreferences: {
    autoEscalateAccessIssues: boolean;
    autoEscalateRefundRisk: boolean;
  };
  hostawayAccounts: Array<{
    id: string;
    name: string;
    apiBaseUrl: string;
    active: boolean;
  }>;
};

const defaultSettings: AppSettingsRecord = {
  schedulerEnabled: true,
  defaultTimezone: "Europe/London",
  reportSendTime: "18:00",
  recipients: [],
  summaryPreferences: {
    includeReviews: true,
    includeEscalationsOnlyWhenOpen: true
  },
  escalationPreferences: {
    autoEscalateAccessIssues: true,
    autoEscalateRefundRisk: true
  },
  hostawayAccounts: []
};

function getSettingsPath(): string {
  return path.join(app.getPath("userData"), "settings.json");
}

export async function loadSettings(): Promise<AppSettingsRecord> {
  const settingsPath = getSettingsPath();
  try {
    const text = await fs.readFile(settingsPath, "utf8");
    const parsed = JSON.parse(text) as Partial<AppSettingsRecord>;
    return {
      ...defaultSettings,
      ...parsed,
      summaryPreferences: {
        ...defaultSettings.summaryPreferences,
        ...(parsed.summaryPreferences ?? {})
      },
      escalationPreferences: {
        ...defaultSettings.escalationPreferences,
        ...(parsed.escalationPreferences ?? {})
      },
      hostawayAccounts: parsed.hostawayAccounts ?? []
    };
  } catch {
    return defaultSettings;
  }
}

export async function saveSettings(next: AppSettingsRecord): Promise<void> {
  const settingsPath = getSettingsPath();
  await fs.mkdir(path.dirname(settingsPath), { recursive: true });
  await fs.writeFile(settingsPath, JSON.stringify(next, null, 2), "utf8");
}
