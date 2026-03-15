import { randomUUID } from "node:crypto";
import type { ExtractedEvent, ExtractionRunInput, ExtractionRunRecord } from "@str-ops/shared-contracts";
import { z } from "zod";
import { readCollection, writeCollection } from "../../infra/db/local-json.store";
import { getRuntimeSettings } from "../settings/settings.runtime";
import { listConversationsForExtraction } from "../conversations/conversations.service";
import { EXTRACTION_SYSTEM_PROMPT, EXTRACTION_TARGET_SCHEMA } from "../../infra/integrations/openai/prompts/extraction.prompt";

const ExtractionOutputSchema = z.object({
  events: z.array(
    z.object({
      property: z.string().optional().default(""),
      category: z.string().default("guest_issue"),
      subcategory: z.string().optional().default(""),
      severity: z.enum(["low", "medium", "high", "critical"]).default("low"),
      status: z.enum(["open", "resolved", "scheduled", "pending"]).default("open"),
      escalation_flag: z.boolean().default(false),
      refund_risk: z.boolean().default(false),
      review_risk: z.boolean().default(false),
      guest_sentiment: z.enum(["calm", "unhappy", "frustrated", "angry", "unknown"]).default("unknown"),
      short_summary: z.string().default(""),
      detailed_summary: z.string().default(""),
      source_snippets: z.array(z.string()).default([]),
      confidence: z.preprocess((value) => normalizeConfidence(value), z.number().min(0).max(1)).default(0.5)
    })
  )
});

function normalizeConfidence(value: unknown): number {
  const asNumber = typeof value === "string" ? Number(value) : value;
  if (typeof asNumber !== "number" || !Number.isFinite(asNumber)) return 0.5;

  if (asNumber > 1 && asNumber <= 100) return asNumber / 100;
  if (asNumber > 100) return 1;
  if (asNumber < 0) return 0;
  return asNumber;
}

function normalizeExtractionPayload(payload: unknown): unknown {
  if (!payload || typeof payload !== "object") return payload;
  const record = payload as Record<string, unknown>;
  const eventsValue = record["events"];
  if (!Array.isArray(eventsValue)) return payload;

  const normalizedEvents = eventsValue.map((event) => {
    if (!event || typeof event !== "object") return event;
    const item = { ...(event as Record<string, unknown>) };
    item["confidence"] = normalizeConfidence(item["confidence"]);
    return item;
  });

  return {
    ...record,
    events: normalizedEvents
  };
}

type PersistedExtractionRun = ExtractionRunRecord;

type PersistedExtractedEvent = ExtractedEvent & {
  clientId?: string;
  hostawayAccountId?: string;
  propertyId?: string;
};

function extractJsonFromResponse(text: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) return trimmed;

  const codeBlockMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (codeBlockMatch && codeBlockMatch[1]) {
    return codeBlockMatch[1].trim();
  }

  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }

  throw new Error("No JSON payload found in extraction response");
}

function heuristicExtract(text: string): z.infer<typeof ExtractionOutputSchema> {
  const t = text.toLowerCase();
  const events: z.infer<typeof ExtractionOutputSchema>["events"] = [];

  const pushEvent = (event: (typeof events)[number]) => {
    const exists = events.some((item) => item.category === event.category && item.short_summary === event.short_summary);
    if (!exists) events.push(event);
  };

  if (/(lock|locked out|can'?t get in|cannot access|door code)/.test(t)) {
    pushEvent({
      category: "access_issue",
      subcategory: "entry_failure",
      severity: "high",
      status: "open",
      escalation_flag: true,
      refund_risk: false,
      review_risk: true,
      guest_sentiment: "frustrated",
      short_summary: "Guest reported property access issue",
      detailed_summary: "Conversation indicates lockout or entry-code failure.",
      source_snippets: [text.slice(0, 220)],
      confidence: 0.76,
      property: ""
    });
  }

  if (/(cleaner|cleaning|not ready|turnover|no show)/.test(t)) {
    pushEvent({
      category: "cleaner_issue",
      subcategory: "turnover_readiness",
      severity: "high",
      status: "pending",
      escalation_flag: true,
      refund_risk: true,
      review_risk: true,
      guest_sentiment: "unhappy",
      short_summary: "Cleaner readiness risk for check-in",
      detailed_summary: "Conversation suggests delay or no-show affecting readiness.",
      source_snippets: [text.slice(0, 220)],
      confidence: 0.71,
      property: ""
    });
  }

  if (/(wifi|internet|router)/.test(t)) {
    pushEvent({
      category: "wifi_issue",
      subcategory: "internet_connectivity",
      severity: "medium",
      status: "open",
      escalation_flag: false,
      refund_risk: false,
      review_risk: true,
      guest_sentiment: "unhappy",
      short_summary: "Guest reported WiFi connectivity issue",
      detailed_summary: "Connectivity complaint appears unresolved in conversation.",
      source_snippets: [text.slice(0, 220)],
      confidence: 0.67,
      property: ""
    });
  }

  if (/(broken|repair|maintenance|hvac|ac|heating|leak|plumbing)/.test(t)) {
    pushEvent({
      category: "maintenance",
      subcategory: "general_maintenance",
      severity: "medium",
      status: "pending",
      escalation_flag: /tonight|today|urgent|critical/.test(t),
      refund_risk: /refund|compensation/.test(t),
      review_risk: true,
      guest_sentiment: "frustrated",
      short_summary: "Maintenance issue reported",
      detailed_summary: "Conversation references maintenance work or unresolved fault.",
      source_snippets: [text.slice(0, 220)],
      confidence: 0.7,
      property: ""
    });
  }

  if (/(refund|chargeback|airbnb complaint|bad review|one star)/.test(t)) {
    pushEvent({
      category: "refund_risk",
      subcategory: "compensation_request",
      severity: "high",
      status: "open",
      escalation_flag: true,
      refund_risk: true,
      review_risk: true,
      guest_sentiment: "angry",
      short_summary: "Refund or review-risk signal detected",
      detailed_summary: "Conversation includes refund, complaint, or bad review threat.",
      source_snippets: [text.slice(0, 220)],
      confidence: 0.79,
      property: ""
    });
  }

  return { events };
}

async function runOpenAiExtraction(apiKey: string, text: string): Promise<z.infer<typeof ExtractionOutputSchema>> {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: "gpt-4.1-mini",
      temperature: 0.1,
      messages: [
        { role: "system", content: EXTRACTION_SYSTEM_PROMPT },
        {
          role: "user",
          content: `Target JSON schema:\n${JSON.stringify(EXTRACTION_TARGET_SCHEMA)}\n\nConversation:\n${text}`
        }
      ]
    })
  });

  if (!response.ok) {
    throw new Error(`OpenAI request failed: HTTP ${response.status}`);
  }

  const body = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const content = body.choices?.[0]?.message?.content ?? "";
  const parsedJson = JSON.parse(extractJsonFromResponse(content));
  return ExtractionOutputSchema.parse(normalizeExtractionPayload(parsedJson));
}

async function saveRun(run: PersistedExtractionRun): Promise<void> {
  const rows = await readCollection<PersistedExtractionRun>("extraction_runs");
  rows.push(run);
  await writeCollection("extraction_runs", rows);
}

async function saveEvents(events: PersistedExtractedEvent[]): Promise<void> {
  if (events.length === 0) return;

  const rows = await readCollection<PersistedExtractedEvent>("extracted_events");
  rows.push(...events);
  await writeCollection("extracted_events", rows);
}

export async function runExtraction(input: ExtractionRunInput): Promise<ExtractionRunRecord> {
  const settings = await getRuntimeSettings();
  const conversations = await listConversationsForExtraction({
    date: input.date,
    clientId: input.clientId,
    hostawayAccountId: input.hostawayAccountId,
    propertyId: input.propertyId,
    maxConversations: input.maxConversations
  });

  const runId = randomUUID();
  const runStart = new Date().toISOString();

  const extractedEvents: PersistedExtractedEvent[] = [];

  try {
    for (const conversation of conversations) {
      const extracted = settings.openaiApiKey
        ? await runOpenAiExtraction(settings.openaiApiKey, conversation.rawText)
        : heuristicExtract(conversation.rawText);

      for (const event of extracted.events) {
        extractedEvents.push({
          id: randomUUID(),
          rawConversationId: conversation.id,
          eventDate: conversation.conversationDate,
          category: event.category,
          subcategory: event.subcategory || undefined,
          severity: event.severity,
          status: event.status,
          escalationFlag: event.escalation_flag,
          refundRisk: event.refund_risk,
          reviewRisk: event.review_risk,
          guestSentiment: event.guest_sentiment,
          shortSummary: event.short_summary,
          detailedSummary: event.detailed_summary || undefined,
          sourceSnippets: event.source_snippets,
          confidence: event.confidence,
          createdAt: new Date().toISOString(),
          clientId: conversation.clientId,
          hostawayAccountId: conversation.hostawayAccountId,
          propertyId: conversation.propertyId
        });
      }
    }

    await saveEvents(extractedEvents);

    const completedRun: PersistedExtractionRun = {
      id: runId,
      runDate: input.date,
      status: "completed",
      inputConversationCount: conversations.length,
      extractedEventCount: extractedEvents.length,
      createdAt: runStart,
      finishedAt: new Date().toISOString()
    };

    await saveRun(completedRun);
    return completedRun;
  } catch (error) {
    const failedRun: PersistedExtractionRun = {
      id: runId,
      runDate: input.date,
      status: "failed",
      inputConversationCount: conversations.length,
      extractedEventCount: extractedEvents.length,
      errorMessage: (error as Error).message,
      createdAt: runStart,
      finishedAt: new Date().toISOString()
    };
    await saveRun(failedRun);
    throw error;
  }
}

export async function listExtractionRuns(date?: string): Promise<ExtractionRunRecord[]> {
  const local = await readCollection<PersistedExtractionRun>("extraction_runs");
  return local
    .filter((row) => (date ? row.runDate === date : true))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 100);
}

export async function listExtractedEvents(date?: string): Promise<ExtractedEvent[]> {
  const local = await readCollection<PersistedExtractedEvent>("extracted_events");
  return local
    .filter((row) => (date ? row.eventDate === date : true))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 200)
    .map((row) => ({
      id: row.id,
      rawConversationId: row.rawConversationId,
      eventDate: row.eventDate,
      category: row.category,
      subcategory: row.subcategory,
      severity: row.severity,
      status: row.status,
      escalationFlag: row.escalationFlag,
      refundRisk: row.refundRisk,
      reviewRisk: row.reviewRisk,
      guestSentiment: row.guestSentiment,
      shortSummary: row.shortSummary,
      detailedSummary: row.detailedSummary,
      sourceSnippets: row.sourceSnippets,
      confidence: row.confidence,
      createdAt: row.createdAt
    }));
}
