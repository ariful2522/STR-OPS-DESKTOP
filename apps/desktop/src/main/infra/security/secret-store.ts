import { app, safeStorage } from "electron";
import fs from "node:fs/promises";
import path from "node:path";

type SecretMap = Record<string, string>;

type KeytarModule = {
  setPassword: (service: string, account: string, password: string) => Promise<void>;
  getPassword: (service: string, account: string) => Promise<string | null>;
  deletePassword: (service: string, account: string) => Promise<boolean>;
};

const SERVICE_NAME = "str-ops-desktop";
const FALLBACK_FILE = "secrets.bin";

let keytarModule: KeytarModule | null | undefined;

function isKeytarModule(value: unknown): value is KeytarModule {
  if (!value || typeof value !== "object") {
    return false;
  }

  const candidate = value as Partial<KeytarModule>;
  return (
    typeof candidate.setPassword === "function" &&
    typeof candidate.getPassword === "function" &&
    typeof candidate.deletePassword === "function"
  );
}

function resolveKeytarModule(mod: unknown): KeytarModule | null {
  const firstLevel = mod as { default?: unknown } | undefined;
  const secondLevel = (firstLevel?.default as { default?: unknown } | undefined)?.default;

  const candidates: unknown[] = [mod, firstLevel?.default, secondLevel];
  for (const candidate of candidates) {
    if (isKeytarModule(candidate)) {
      return candidate;
    }
  }

  return null;
}

async function getKeytar(): Promise<KeytarModule | null> {
  if (keytarModule !== undefined) {
    return keytarModule;
  }

  try {
    const mod = await import("keytar");
    keytarModule = resolveKeytarModule(mod);
  } catch {
    keytarModule = null;
  }

  return keytarModule;
}

function getFallbackPath(): string {
  return path.join(app.getPath("userData"), FALLBACK_FILE);
}

async function readFallbackMap(): Promise<SecretMap> {
  const target = getFallbackPath();
  try {
    const encrypted = await fs.readFile(target);
    if (safeStorage.isEncryptionAvailable()) {
      const decrypted = safeStorage.decryptString(encrypted);
      return JSON.parse(decrypted) as SecretMap;
    }

    return JSON.parse(encrypted.toString("utf8")) as SecretMap;
  } catch {
    return {};
  }
}

async function writeFallbackMap(next: SecretMap): Promise<void> {
  const target = getFallbackPath();
  await fs.mkdir(path.dirname(target), { recursive: true });

  if (safeStorage.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(JSON.stringify(next));
    await fs.writeFile(target, encrypted);
    return;
  }

  await fs.writeFile(target, JSON.stringify(next), "utf8");
}

export async function setSecret(secretKey: string, value: string): Promise<void> {
  const keytar = await getKeytar();
  if (keytar) {
    try {
      await keytar.setPassword(SERVICE_NAME, secretKey, value);
      return;
    } catch {
      keytarModule = null;
    }
  }

  const map = await readFallbackMap();
  map[secretKey] = value;
  await writeFallbackMap(map);
}

export async function getSecret(secretKey: string): Promise<string | undefined> {
  const keytar = await getKeytar();
  if (keytar) {
    try {
      const value = await keytar.getPassword(SERVICE_NAME, secretKey);
      return value ?? undefined;
    } catch {
      keytarModule = null;
    }
  }

  const map = await readFallbackMap();
  return map[secretKey];
}

export async function deleteSecret(secretKey: string): Promise<void> {
  const keytar = await getKeytar();
  if (keytar) {
    try {
      await keytar.deletePassword(SERVICE_NAME, secretKey);
      return;
    } catch {
      keytarModule = null;
    }
  }

  const map = await readFallbackMap();
  delete map[secretKey];
  await writeFallbackMap(map);
}
