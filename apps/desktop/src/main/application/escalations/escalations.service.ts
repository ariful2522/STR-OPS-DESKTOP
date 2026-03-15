import { randomUUID } from "node:crypto";
import type {
  EscalationEvaluateInput,
  EscalationListFilters,
  EscalationRecord,
  EscalationUpdateInput,
  ExtractedEvent,
  OperationLogRecord
} from "@str-ops/shared-contracts";
import { evaluateEscalation } from "../../domain/rules/escalation.rule-engine";
import { readCollection, writeCollection } from "../../infra/db/local-json.store";

type EscalationRecordLocal = EscalationRecord;

async function listEvents(date: string): Promise<ExtractedEvent[]> {
  const local = await readCollection<ExtractedEvent>("extracted_events");
  return local.filter((row) => row.eventDate === date && row.status !== "resolved");
}

async function listLogs(date: string): Promise<OperationLogRecord[]> {
  const local = await readCollection<OperationLogRecord>("operations_logs");
  return local.filter((row) => row.logDate === date && row.status !== "resolved");
}

async function listExisting(date: string): Promise<EscalationRecord[]> {
  const local = await readCollection<EscalationRecordLocal>("escalations");
  return local.filter((row) => row.escalationDate === date);
}

async function saveEscalations(items: EscalationRecord[]): Promise<void> {
  if (items.length === 0) return;

  const local = await readCollection<EscalationRecordLocal>("escalations");
  local.push(...items);
  await writeCollection("escalations", local);
}

export async function evaluateEscalationsForDate(input: EscalationEvaluateInput): Promise<{ created: number }> {
  const [events, logs, existing] = await Promise.all([listEvents(input.date), listLogs(input.date), listExisting(input.date)]);

  const existingKeys = new Set(existing.map((row) => `${row.sourceType}:${row.sourceId}:${row.reason}`));
  const toCreate: EscalationRecord[] = [];

  for (const event of events) {
    const decision = evaluateEscalation({
      category: event.category,
      severity: event.severity,
      reviewRisk: event.reviewRisk,
      refundRisk: event.refundRisk,
      sameDayTurnoverRisk: event.category === "cleaner_issue" || event.category === "housekeeping_issue"
    });

    if (!decision.escalation_flag) continue;

    const key = `extracted_event:${event.id}:${decision.reason}`;
    if (existingKeys.has(key)) continue;

    const now = new Date().toISOString();
    toCreate.push({
      id: randomUUID(),
      escalationDate: input.date,
      clientId: input.clientId,
      hostawayAccountId: input.hostawayAccountId,
      propertyId: input.propertyId,
      reason: `${decision.reason} - ${event.shortSummary}`,
      priority: decision.priority,
      status: "open",
      notes: undefined,
      sourceType: "extracted_event",
      sourceId: event.id,
      detectedAt: now,
      createdAt: now,
      updatedAt: now
    });
  }

  for (const log of logs) {
    const decision = evaluateEscalation({
      category: log.category,
      severity: log.severity,
      sameDayTurnoverRisk: log.category === "cleaner_issue",
      reviewRisk: false,
      refundRisk: false
    });

    if (!decision.escalation_flag) continue;

    const key = `operations_log:${log.id}:${decision.reason}`;
    if (existingKeys.has(key)) continue;

    const now = new Date().toISOString();
    toCreate.push({
      id: randomUUID(),
      escalationDate: input.date,
      clientId: input.clientId,
      hostawayAccountId: input.hostawayAccountId,
      propertyId: input.propertyId,
      reason: `${decision.reason} - ${log.shortNote}`,
      priority: decision.priority,
      status: "open",
      notes: undefined,
      sourceType: "operations_log",
      sourceId: log.id,
      detectedAt: now,
      createdAt: now,
      updatedAt: now
    });
  }

  await saveEscalations(toCreate);
  return { created: toCreate.length };
}

export async function listEscalations(filters: EscalationListFilters): Promise<EscalationRecord[]> {
  const local = await readCollection<EscalationRecordLocal>("escalations");
  return local
    .filter((row) => (filters.date ? row.escalationDate === filters.date : true))
    .filter((row) => (filters.status ? row.status === filters.status : true))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, filters.limit ?? 100);
}

export async function updateEscalation(input: EscalationUpdateInput): Promise<EscalationRecord> {
  const local = await readCollection<EscalationRecordLocal>("escalations");
  const idx = local.findIndex((row) => row.id === input.id);
  if (idx < 0) throw new Error("Escalation not found");

  const current = local[idx];
  if (!current) throw new Error("Escalation not found");

  const updated: EscalationRecord = {
    ...current,
    status: input.status,
    notes: input.notes ?? current.notes,
    resolvedAt: input.status === "resolved" ? new Date().toISOString() : current.resolvedAt,
    updatedAt: new Date().toISOString()
  };

  local[idx] = updated;
  await writeCollection("escalations", local);
  return updated;
}
