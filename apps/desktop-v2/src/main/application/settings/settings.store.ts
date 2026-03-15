import { app } from "electron";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { AppSettings } from "../../../shared/schemas";
import { AppSettingsSchema } from "../../../shared/schemas";

const DEFAULTS: AppSettings = {
  schedulerEnabled: true,
  reportTime: "18:00",
  openaiModel: "gpt-4o-mini",
  hostawayAccounts: []
};

function settingsPath(): string {
  return path.join(app.getPath("userData"), "str-ops-v2-settings.json");
}

export async function loadSettings(): Promise<AppSettings> {
  const fp = settingsPath();
  if (!existsSync(fp)) return DEFAULTS;
  try {
    const raw = readFileSync(fp, "utf8");
    const parsed = AppSettingsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), "utf8");
}
