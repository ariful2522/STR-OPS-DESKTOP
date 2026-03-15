import { app, BrowserWindow } from "electron";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { registerIpcHandlers } from "./ipc/register-handlers";
import { startScheduler, stopScheduler } from "./scheduler/scheduler.service";
import { loadSettings } from "./application/settings/settings.store";
import { runHostawaySync } from "./application/hostaway/hostaway-sync.service";
import { ingestHostawayMessagesForDate } from "./application/conversations/conversations.service";
import { runExtraction } from "./application/extraction/extraction.service";
import { evaluateEscalationsForDate } from "./application/escalations/escalations.service";
import { generateDailySummary } from "./application/summary/summary.service";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let mainWindow: BrowserWindow | null = null;

function parseDiagnosticDates(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((value) => value.trim())
    .filter((value) => /^\d{4}-\d{2}-\d{2}$/.test(value));
}

async function runDiagnosticDates(dates: string[]): Promise<void> {
  const settings = await loadSettings();
  const timezone = settings.defaultTimezone;

  for (const date of dates) {
    console.log(`[diag] start ${date}`);
    try {
      await runHostawaySync({ syncType: "full", syncDate: date });
      const ingestion = await ingestHostawayMessagesForDate({ date, maxPages: 50 });
      const extraction = await runExtraction({ date, maxConversations: 200 });
      await evaluateEscalationsForDate({ date });
      const summary = await generateDailySummary({ date, timezone, includeExecutiveSummary: true });

      const warningText = ingestion.warnings?.length ? ` warnings=${ingestion.warnings.join(" | ")}` : "";
      const endpointText = ingestion.endpointDiagnostics?.length
        ? ` endpoints=${ingestion.endpointDiagnostics
            .map((d) => `${d.endpoint}:${d.status}${d.httpStatus ? `(${d.httpStatus})` : ""}:matched=${d.matchedDateRows}`)
            .join(",")}`
        : "";

      console.log(
        `[diag] date=${date} ingested=${ingestion.inserted}/${ingestion.fetched} skipped=${ingestion.skipped} extracted=${extraction.extractedEventCount} summary=${summary.id}${warningText}${endpointText}`
      );
    } catch (error) {
      console.error(`[diag] date=${date} failed: ${(error as Error).message}`);
    }
  }
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1200,
    minHeight: 800,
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
    const defaultRendererFile = path.join(__dirname, "../../out/renderer/index.html");
    const fileCandidates = [
      defaultRendererFile,
      path.join(__dirname, "../renderer/index.html")
    ];

    const target = fileCandidates.find((candidate) => existsSync(candidate));

    void mainWindow.loadFile(target ?? defaultRendererFile);
  }
}

app.whenReady().then(() => {
  const diagnosticDates = parseDiagnosticDates(process.env["DIAGNOSTIC_DATES"]);

  if (diagnosticDates.length > 0) {
    registerIpcHandlers();
    void runDiagnosticDates(diagnosticDates)
      .catch((error) => {
        console.error(`[diag] run failed: ${(error as Error).message}`);
      })
      .finally(() => {
        stopScheduler();
        app.quit();
      });
    return;
  }

  registerIpcHandlers();
  void startScheduler();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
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
