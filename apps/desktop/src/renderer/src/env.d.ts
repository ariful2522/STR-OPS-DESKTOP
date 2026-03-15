import type { IpcApi } from "@str-ops/shared-contracts";

declare global {
  interface Window {
    opsApi: IpcApi;
  }
}

export {};
