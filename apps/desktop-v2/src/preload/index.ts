import { contextBridge, ipcRenderer } from "electron";
import type { IpcApi } from "../shared/ipc";

const api: IpcApi = {
  dashboard: {
    getOverview: (filters) => ipcRenderer.invoke("dashboard:getOverview", filters)
  },
  reports: {
    getDaily: (input) => ipcRenderer.invoke("reports:getDaily", input),
    getWeekly: (input) => ipcRenderer.invoke("reports:getWeekly", input),
    getMonthly: (input) => ipcRenderer.invoke("reports:getMonthly", input),
    listDailyHistory: (input) => ipcRenderer.invoke("reports:listDailyHistory", input),
    listWeeklyHistory: (input) => ipcRenderer.invoke("reports:listWeeklyHistory", input),
    listMonthlyHistory: (input) => ipcRenderer.invoke("reports:listMonthlyHistory", input),
    generate: (input) => ipcRenderer.invoke("reports:generate", input)
  },
  escalations: {
    list: (filters) => ipcRenderer.invoke("escalations:list", filters),
    update: (input) => ipcRenderer.invoke("escalations:update", input),
    evaluate: (input) => ipcRenderer.invoke("escalations:evaluate", input)
  },
  settings: {
    get: () => ipcRenderer.invoke("settings:get"),
    save: (input) => ipcRenderer.invoke("settings:save", input),
    testConnections: () => ipcRenderer.invoke("settings:testConnections"),
    getSchedulerStatus: () => ipcRenderer.invoke("settings:getSchedulerStatus"),
    runPipelineNow: (input) => ipcRenderer.invoke("settings:runPipelineNow", input)
  }
};

contextBridge.exposeInMainWorld("opsApi", api);
