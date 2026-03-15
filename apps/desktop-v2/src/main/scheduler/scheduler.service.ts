import { DateTime } from "luxon";
import { loadSettings } from "../application/settings/settings.store";
import { runPipeline } from "../application/pipeline/pipeline.service";
import type { SchedulerStatus, PipelineRunResult } from "../../shared/ipc";

const TZ = "Europe/London";

let intervalId: ReturnType<typeof setInterval> | null = null;
let isRunning = false;
let lastRunAt: string | undefined;
let lastRunStatus: "success" | "failed" | "running" | undefined;
const ranKeys = new Set<string>();

function todayRunKey(): string {
  return DateTime.now().setZone(TZ).toISODate() ?? new Date().toISOString().slice(0, 10);
}

async function tick(): Promise<void> {
  const settings = await loadSettings();
  if (!settings.schedulerEnabled) return;

  const now = DateTime.now().setZone(TZ);
  const [hh, mm] = settings.reportTime.split(":").map(Number);

  if (now.hour !== hh || now.minute !== mm) return;

  const runKey = todayRunKey();
  if (ranKeys.has(runKey)) return;
  ranKeys.add(runKey);

  if (isRunning) return;
  isRunning = true;
  lastRunStatus = "running";

  try {
    const result = await runPipeline(runKey);
    lastRunAt = new Date().toISOString();
    lastRunStatus = result.status === "success" ? "success" : "failed";
  } catch (err) {
    lastRunAt = new Date().toISOString();
    lastRunStatus = "failed";
    console.error("[scheduler] pipeline error:", (err as Error).message);
  } finally {
    isRunning = false;
  }
}

export function startScheduler(): void {
  if (intervalId) return;
  intervalId = setInterval(() => {
    void tick();
  }, 60_000);
  console.log("[scheduler] started — checking every 60s");
}

export function stopScheduler(): void {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
}

export function getSchedulerStatus(): SchedulerStatus {
  return {
    enabled: intervalId !== null,
    currentlyRunning: isRunning,
    lastRunAt,
    lastRunStatus
  };
}

export async function runPipelineNow(date?: string): Promise<PipelineRunResult> {
  if (isRunning) {
    return {
      date: date ?? todayRunKey(),
      status: "failed",
      steps: [{ step: "gate", status: "skipped", detail: "Pipeline already running" }],
      durationMs: 0
    };
  }

  isRunning = true;
  lastRunStatus = "running";

  try {
    const result = await runPipeline(date);
    lastRunAt = new Date().toISOString();
    lastRunStatus = result.status === "success" ? "success" : "failed";
    return result;
  } catch (err) {
    lastRunAt = new Date().toISOString();
    lastRunStatus = "failed";
    const msg = (err as Error).message;
    return {
      date: date ?? todayRunKey(),
      status: "failed",
      steps: [{ step: "pipeline", status: "failed", detail: msg }],
      durationMs: 0
    };
  } finally {
    isRunning = false;
  }
}
