import { DateTime } from "luxon";
import { randomUUID } from "node:crypto";
import { readCollection, writeCollection } from "../infra/db/local-json.store";
import { loadSettings } from "../application/settings/settings.store";
import { evaluateEscalationsForDate } from "../application/escalations/escalations.service";
import { generateDailySummary, listDailySummaryHistory } from "../application/summary/summary.service";

export type SchedulerConfig = {
  timezone: string;
  reportSendTime: string; // HH:mm
};

type SchedulerRunRecord = {
  id: string;
  runDate: string;
  timezone: string;
  reportSendTime: string;
  status: "success" | "failed";
  message?: string;
  startedAt: string;
  finishedAt: string;
};

export type SchedulerStatus = {
  enabled: boolean;
  inFlight: boolean;
  timezone: string;
  reportSendTime: string;
  nextRunAtLocal?: string;
  lastRunAt?: string;
  lastRunStatus?: "success" | "failed";
  lastRunMessage?: string;
};

type SchedulerState = {
  intervalId?: NodeJS.Timeout;
  inFlight: boolean;
  lastRunKey?: string;
};

const state: SchedulerState = {
  inFlight: false
};

const TICK_MS = 60_000;

function parseTime(sendTime: string): { hour: number; minute: number } {
  const [hourRaw, minuteRaw] = sendTime.split(":");
  return {
    hour: Number(hourRaw),
    minute: Number(minuteRaw)
  };
}

function getRunKey(date: string, reportSendTime: string): string {
  return `${date}-${reportSendTime}`;
}

function isPastOrEqualSchedule(localTime: DateTime, reportSendTime: string): boolean {
  const { hour, minute } = parseTime(reportSendTime);
  if (localTime.hour > hour) return true;
  return localTime.hour === hour && localTime.minute >= minute;
}

async function appendSchedulerRun(record: SchedulerRunRecord): Promise<void> {
  const rows = await readCollection<SchedulerRunRecord>("scheduler_runs");
  rows.push(record);
  await writeCollection("scheduler_runs", rows);
}

async function alreadySucceededForDate(runDate: string): Promise<boolean> {
  const rows = await readCollection<SchedulerRunRecord>("scheduler_runs");
  return rows.some((row) => row.runDate === runDate && row.status === "success");
}

async function summaryAlreadyExists(runDate: string): Promise<boolean> {
  const rows = await listDailySummaryHistory({ date: runDate, limit: 5 });
  return rows.length > 0;
}

async function runDailyPipeline(runDate: string, config: SchedulerConfig): Promise<SchedulerRunRecord> {
  if (state.inFlight) {
    const now = new Date().toISOString();
    return {
      id: randomUUID(),
      runDate,
      timezone: config.timezone,
      reportSendTime: config.reportSendTime,
      status: "failed",
      message: "Pipeline already running",
      startedAt: now,
      finishedAt: now
    };
  }
  state.inFlight = true;

  const startedAt = new Date().toISOString();
  try {
    const summaryExists = await summaryAlreadyExists(runDate);
    let pipelineMessage = "Daily pipeline completed";

    if (!summaryExists) {
      pipelineMessage = "Daily pipeline completed (lite mode: hostaway sync, conversation intake, and AI extraction are disabled)";

      await evaluateEscalationsForDate({ date: runDate });
      await generateDailySummary({ date: runDate, timezone: config.timezone, includeExecutiveSummary: true });
    }

    const successRecord: SchedulerRunRecord = {
      id: randomUUID(),
      runDate,
      timezone: config.timezone,
      reportSendTime: config.reportSendTime,
      status: "success",
      message: summaryExists ? "Skipped generation: summary already exists" : pipelineMessage,
      startedAt,
      finishedAt: new Date().toISOString()
    };
    await appendSchedulerRun(successRecord);
    return successRecord;
  } catch (error) {
    const failedRecord: SchedulerRunRecord = {
      id: randomUUID(),
      runDate,
      timezone: config.timezone,
      reportSendTime: config.reportSendTime,
      status: "failed",
      message: (error as Error).message,
      startedAt,
      finishedAt: new Date().toISOString()
    };
    await appendSchedulerRun(failedRecord);
    return failedRecord;
  } finally {
    state.inFlight = false;
  }
}

async function checkSchedulerTick(nowUtc = DateTime.utc(), isCatchup = false): Promise<void> {
  const settings = await loadSettings();
  if (!settings.schedulerEnabled) return;

  const config: SchedulerConfig = {
    timezone: settings.defaultTimezone,
    reportSendTime: settings.reportSendTime
  };

  const localNow = nowUtc.setZone(config.timezone);
  const runDate = localNow.toISODate();
  if (!runDate) return;

  const runKey = getRunKey(runDate, config.reportSendTime);
  const shouldRunNow = shouldRunDailySummary(nowUtc, config);
  const wasSuccessful = await alreadySucceededForDate(runDate);

  if (wasSuccessful) {
    state.lastRunKey = runKey;
    return;
  }

  if (shouldRunNow && state.lastRunKey !== runKey) {
    state.lastRunKey = runKey;
    await runDailyPipeline(runDate, config);
    return;
  }

  if (isCatchup && isPastOrEqualSchedule(localNow, config.reportSendTime) && state.lastRunKey !== runKey) {
    state.lastRunKey = runKey;
    await runDailyPipeline(runDate, config);
  }
}

export async function startScheduler(): Promise<void> {
  if (state.intervalId) {
    return;
  }

  await checkSchedulerTick(DateTime.utc(), true);

  state.intervalId = setInterval(() => {
    void checkSchedulerTick(DateTime.utc(), false);
  }, TICK_MS);
}

export function stopScheduler(): void {
  if (state.intervalId) {
    clearInterval(state.intervalId);
    state.intervalId = undefined;
  }
}

export async function getSchedulerStatus(): Promise<SchedulerStatus> {
  const settings = await loadSettings();
  const nowLocal = DateTime.utc().setZone(settings.defaultTimezone);
  const { hour, minute } = parseTime(settings.reportSendTime);

  let nextRun = nowLocal.set({ hour, minute, second: 0, millisecond: 0 });
  if (nextRun <= nowLocal) {
    nextRun = nextRun.plus({ days: 1 });
  }

  const rows = await readCollection<SchedulerRunRecord>("scheduler_runs");
  const last = rows.sort((a, b) => b.finishedAt.localeCompare(a.finishedAt))[0];

  return {
    enabled: settings.schedulerEnabled,
    inFlight: state.inFlight,
    timezone: settings.defaultTimezone,
    reportSendTime: settings.reportSendTime,
    nextRunAtLocal: nextRun.toISO() ?? undefined,
    lastRunAt: last?.finishedAt,
    lastRunStatus: last?.status,
    lastRunMessage: last?.message
  };
}

export async function runDailyPipelineNow(): Promise<{ runDate: string; status: "success" | "failed"; message?: string }> {
  const settings = await loadSettings();
  const nowLocal = DateTime.utc().setZone(settings.defaultTimezone);
  const runDate = nowLocal.toISODate();
  if (!runDate) {
    throw new Error("Unable to resolve run date");
  }

  const record = await runDailyPipeline(runDate, {
    timezone: settings.defaultTimezone,
    reportSendTime: settings.reportSendTime
  });

  return {
    runDate,
    status: record.status,
    message: record.message
  };
}

export function shouldRunDailySummary(nowUtc = DateTime.utc(), config: SchedulerConfig): boolean {
  const { hour, minute } = parseTime(config.reportSendTime);
  const local = nowUtc.setZone(config.timezone);

  return local.hour === hour && local.minute === minute;
}
