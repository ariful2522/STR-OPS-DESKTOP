import { randomUUID } from "node:crypto";
import { DateTime } from "luxon";
import { readCollection, writeCollection } from "../../infra/db/local-json.store";
import { runHostawaySync } from "../hostaway/hostaway-sync.service";
import { ingestConversationsForDate } from "../conversations/conversations.service";
import { runExtraction } from "../extraction/extraction.service";
import { computeResponseRate } from "../response-rate/response-rate.service";
import { evaluateEscalationsForDate } from "../escalations/escalations.service";
import { generateDailyReport } from "../reports/report.service";
import type { PipelineRunRecord } from "../../../shared/schemas";
import type { PipelineRunResult } from "../../../shared/ipc";

const TZ = "Europe/London";

type StepResult = {
  step: string;
  status: "success" | "failed" | "skipped";
  durationMs: number;
  detail?: string;
};

async function runStep<T>(
  name: string,
  fn: () => Promise<T>
): Promise<{ result: T | null; stepResult: StepResult }> {
  const t0 = Date.now();
  try {
    const result = await fn();
    return {
      result,
      stepResult: {
        step: name,
        status: "success",
        durationMs: Date.now() - t0
      }
    };
  } catch (err) {
    return {
      result: null,
      stepResult: {
        step: name,
        status: "failed",
        durationMs: Date.now() - t0,
        detail: (err as Error).message
      }
    };
  }
}

export async function runPipeline(date?: string): Promise<PipelineRunResult> {
  const targetDate =
    date ?? DateTime.now().setZone(TZ).toISODate() ?? new Date().toISOString().slice(0, 10);

  const t0 = Date.now();
  const startedAt = new Date().toISOString();
  const steps: StepResult[] = [];

  // 1. Sync Hostaway (reservations + revenue)
  const sync = await runStep("hostaway_sync", () =>
    runHostawaySync({ syncDate: targetDate, force: false })
  );
  steps.push(sync.stepResult);

  // 2. Ingest conversations
  const ingest = await runStep("conversation_ingest", () =>
    ingestConversationsForDate({ date: targetDate })
  );
  steps.push(ingest.stepResult);

  // 3. Extract events via AI / heuristic
  const extract = await runStep("extraction", () =>
    runExtraction({ date: targetDate })
  );
  steps.push(extract.stepResult);

  // 4. Compute response rates
  const rr = await runStep("response_rate", () =>
    computeResponseRate({ date: targetDate })
  );
  steps.push(rr.stepResult);

  // 5. Evaluate escalations
  const escalate = await runStep("escalation_evaluation", () =>
    evaluateEscalationsForDate({ date: targetDate })
  );
  steps.push(escalate.stepResult);

  // 6. Generate daily report
  const report = await runStep("daily_report", () =>
    generateDailyReport(targetDate, false)
  );
  steps.push(report.stepResult);

  const failed = steps.filter((s) => s.status === "failed").length;
  const status = failed === 0 ? "success" : failed < steps.length ? "partial" : "failed";
  const completedAt = new Date().toISOString();
  const totalDurationMs = Date.now() - t0;

  const record: PipelineRunRecord = {
    id: randomUUID(),
    date: targetDate,
    steps,
    status,
    startedAt,
    completedAt,
    totalDurationMs
  };

  const all = await readCollection<PipelineRunRecord>("pipeline_runs");
  await writeCollection("pipeline_runs", [...all, record]);

  return {
    date: targetDate,
    status,
    steps: steps.map(({ step, status, detail }) => ({ step, status, detail })),
    durationMs: totalDurationMs
  };
}
