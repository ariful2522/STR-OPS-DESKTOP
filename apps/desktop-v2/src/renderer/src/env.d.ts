/// <reference types="vite/client" />

import type { IpcApi } from "@shared/ipc";

interface ImportMetaEnv {
  readonly VITE_STR_OPS_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare global {
  interface Window {
    opsApi?: IpcApi;
  }
}

export {};
