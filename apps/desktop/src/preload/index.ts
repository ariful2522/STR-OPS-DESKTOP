import { contextBridge, ipcRenderer } from "electron";
import type { IpcApi } from "@str-ops/shared-contracts";

const api: IpcApi = {
  dashboard: {
    getOverview: async (filters) => ipcRenderer.invoke("dashboard:getOverview", filters)
  },
  summary: {
    generate: async (input) => ipcRenderer.invoke("summary:generate", input),
    listHistory: async (filters) => ipcRenderer.invoke("summary:listHistory", filters),
    update: async (input) => ipcRenderer.invoke("summary:update", input),
    exportContent: async (input) => ipcRenderer.invoke("summary:exportContent", input),
    exportToFile: async (input) => ipcRenderer.invoke("summary:exportToFile", input)
  },
  escalations: {
    evaluate: async (input) => ipcRenderer.invoke("escalations:evaluate", input),
    list: async (filters) => ipcRenderer.invoke("escalations:list", filters),
    update: async (input) => ipcRenderer.invoke("escalations:update", input)
  },
  settings: {
    get: async () => ipcRenderer.invoke("settings:get"),
    save: async (input) => ipcRenderer.invoke("settings:save", input),
    testConnections: async () => ipcRenderer.invoke("settings:testConnections"),
    getSchedulerStatus: async () => ipcRenderer.invoke("settings:getSchedulerStatus"),
    runDailyPipelineNow: async () => ipcRenderer.invoke("settings:runDailyPipelineNow")
  }
};

contextBridge.exposeInMainWorld("opsApi", api);
