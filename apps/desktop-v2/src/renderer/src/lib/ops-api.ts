import type { IpcApi } from "@shared/ipc";
import { createBrowserApi } from "./browser-api";
import { createHttpApi } from "./http-api";

const browserApi = createBrowserApi();
const apiBaseUrl = import.meta.env.VITE_STR_OPS_API_URL?.trim();
const httpApi = apiBaseUrl ? createHttpApi(apiBaseUrl.replace(/\/$/, "")) : null;

export function isDesktopMode() {
  return typeof window !== "undefined" && typeof window.opsApi !== "undefined";
}

export function deploymentMode() {
  if (isDesktopMode()) return "desktop";
  if (httpApi) return "web-api";
  return "web";
}

export function getOpsApi(): IpcApi {
  if (isDesktopMode()) return window.opsApi!;
  if (httpApi) return httpApi;
  return browserApi;
}