import { app, safeStorage } from "electron";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

let keytar: typeof import("keytar") | null = null;

async function getKeytar(): Promise<typeof import("keytar") | null> {
  if (keytar !== null) return keytar;
  try {
    keytar = await import("keytar");
    return keytar;
  } catch {
    return null;
  }
}

const SERVICE_NAME = "str-ops-desktop-v2";

function fallbackPath(): string {
  return path.join(app.getPath("userData"), "secrets-v2.bin");
}

function loadFallback(): Record<string, string> {
  const fp = fallbackPath();
  if (!existsSync(fp)) return {};
  try {
    const raw = readFileSync(fp);
    const decrypted = safeStorage.decryptString(raw);
    return JSON.parse(decrypted) as Record<string, string>;
  } catch {
    return {};
  }
}

function saveFallback(secrets: Record<string, string>): void {
  const encrypted = safeStorage.encryptString(JSON.stringify(secrets));
  writeFileSync(fallbackPath(), encrypted);
}

export async function setSecret(key: string, value: string): Promise<void> {
  const kt = await getKeytar();
  if (kt) {
    await kt.setPassword(SERVICE_NAME, key, value);
    return;
  }
  const secrets = loadFallback();
  secrets[key] = value;
  saveFallback(secrets);
}

export async function getSecret(key: string): Promise<string | undefined> {
  const kt = await getKeytar();
  if (kt) {
    const val = await kt.getPassword(SERVICE_NAME, key);
    return val ?? undefined;
  }
  const secrets = loadFallback();
  return secrets[key];
}

export async function deleteSecret(key: string): Promise<void> {
  const kt = await getKeytar();
  if (kt) {
    await kt.deletePassword(SERVICE_NAME, key);
    return;
  }
  const secrets = loadFallback();
  delete secrets[key];
  saveFallback(secrets);
}
