import { app, BrowserWindow } from "electron";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { registerIpcHandlers } from "./ipc/register-handlers";
import { startScheduler, stopScheduler } from "./scheduler/scheduler.service";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let mainWindow: BrowserWindow | null = null;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1200,
    minHeight: 800,
    title: "STR Ops Desktop v2",
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.mjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  if (process.env["ELECTRON_RENDERER_URL"]) {
    void mainWindow.loadURL(process.env["ELECTRON_RENDERER_URL"]);
  } else {
    const candidates = [
      path.join(__dirname, "../../out/renderer/index.html"),
      path.join(__dirname, "../renderer/index.html")
    ];
    const target = candidates.find((p) => existsSync(p)) ?? candidates[0]!;
    void mainWindow.loadFile(target);
  }
}

app.whenReady().then(() => {
  registerIpcHandlers();
  startScheduler();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    stopScheduler();
    app.quit();
  }
});

app.on("before-quit", () => {
  stopScheduler();
});
