import { randomUUID } from "node:crypto";
import { readCollection, writeCollection, upsertById } from "../../infra/db/local-json.store";
import { listExtractedEvents } from "../extraction/extraction.service";
import { evaluateEscalation } from "../../domain/rules/escalation.rule-engine";
import type { EscalationRecord, EscalationListFilters, EscalationUpdateInput } from "../../../shared/schemas";

export async function evaluateEscalationsForDate(
  params: { date: string }
): Promise<{ created: number }> {
  const events = await listExtractedEvents({ date: params.date });
  if (events.length === 0) return { created: 0 };

  const existing = await readCollection<EscalationRecord>("escalations");
  const existingKeys = new Set(
    existing
      .filter((e) => e.date === params.date)
      .map((e) => `${e.sourceType}:${e.sourceId}:${e.reason}`)
  );

  const newEscalations: EscalationRecord[] = [];
  const now = new Date().toISOString();

  for (const event of events) {
    const decision = evaluateEscalation(event);
    if (!decision.escalate) continue;

    const key = `extracted_event:${event.id}:${decision.reason}`;
    if (existingKeys.has(key)) continue;

    newEscalations.push({
      id: randomUUID(),
      date: params.date,
      priority: decision.priority,
      sourceType: "extracted_event",
      sourceId: event.id,
      reason: decision.reason,
      property: event.property,
      summary: event.shortSummary,
      status: "open",
      createdAt: now
    });

    existingKeys.add(key);
  }

  if (newEscalations.length > 0) {
    await writeCollection("escalations", [...existing, ...newEscalations]);
  }

  return { created: newEscalations.length };
}

export async function listEscalations(
  filters: Partial<EscalationListFilters> = {}
): Promise<EscalationRecord[]> {
  const all = await readCollection<EscalationRecord>("escalations");

  return all
    .filter((e) => {
      if (filters.date && e.date !== filters.date) return false;
      if (filters.dateFrom && e.date < filters.dateFrom) return false;
      if (filters.dateTo && e.date > filters.dateTo) return false;
      if (filters.status && e.status !== filters.status) return false;
      if (filters.priority && e.priority !== filters.priority) return false;
      return true;
    })
    .sort((a, b) => {
      const priorityOrder = { critical: 0, urgent: 1, normal: 2 };
      const pd = priorityOrder[a.priority] - priorityOrder[b.priority];
      if (pd !== 0) return pd;
      return b.createdAt.localeCompare(a.createdAt);
    })
    .slice(0, filters.limit ?? 100);
}

export async function updateEscalation(input: EscalationUpdateInput): Promise<EscalationRecord> {
  const all = await readCollection<EscalationRecord>("escalations");
  const record = all.find((e) => e.id === input.id);
  if (!record) throw new Error(`Escalation ${input.id} not found`);

  const updated: EscalationRecord = {
    ...record,
    status: input.status,
    note: input.note ?? record.note,
    resolvedAt: input.status === "resolved" ? new Date().toISOString() : record.resolvedAt
  };

  await upsertById("escalations", updated);
  return updated;
}
