import { randomUUID } from "node:crypto";
import { readCollection, writeCollection } from "../../infra/db/local-json.store";
import { getRuntimeSettings } from "../settings/settings.runtime";
import { listConversations } from "../conversations/conversations.service";
import { buildExtractionPrompt } from "../../infra/integrations/openai/prompts/extraction.prompt";
import type { ExtractedEvent, GuestSentiment, Severity, EventStatus } from "../../../shared/schemas";
import { GuestSentimentSchema, SeveritySchema, EventStatusSchema } from "../../../shared/schemas";

type RawEvent = {
  property?: unknown;
  category?: unknown;
  subcategory?: unknown;
  severity?: unknown;
  status?: unknown;
  escalation_flag?: unknown;
  refund_risk?: unknown;
  review_risk?: unknown;
  guest_sentiment?: unknown;
  short_summary?: unknown;
  detailed_summary?: unknown;
  confidence?: unknown;
};

function extractJsonFromText(text: string): unknown {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;
  try {
    return JSON.parse(jsonMatch[0]);
  } catch {
    return null;
  }
}

function normaliseEvent(raw: RawEvent, conversationId: string, date: string): ExtractedEvent {
  const severity = SeveritySchema.safeParse(String(raw.severity ?? "low").toLowerCase());
  const status = EventStatusSchema.safeParse(String(raw.status ?? "open").toLowerCase());
  const sentiment = GuestSentimentSchema.safeParse(
    String(raw.guest_sentiment ?? "unknown").toLowerCase()
  );

  return {
    id: randomUUID(),
    conversationId,
    date,
    property: typeof raw.property === "string" ? raw.property : undefined,
    category: typeof raw.category === "string" ? raw.category.toLowerCase() : "other",
    subcategory: typeof raw.subcategory === "string" ? raw.subcategory : undefined,
    severity: severity.success ? severity.data : "low",
    status: status.success ? status.data : "open",
    escalationFlag: Boolean(raw.escalation_flag),
    refundRisk: Boolean(raw.refund_risk),
    reviewRisk: Boolean(raw.review_risk),
    guestSentiment: sentiment.success ? sentiment.data : "unknown",
    shortSummary: typeof raw.short_summary === "string" ? raw.short_summary : "Extracted event",
    detailedSummary: typeof raw.detailed_summary === "string" ? raw.detailed_summary : undefined,
    confidence:
      typeof raw.confidence === "number"
        ? Math.max(0, Math.min(1, raw.confidence))
        : 0.7,
    createdAt: new Date().toISOString()
  };
}

/** Heuristic extraction when OpenAI is unavailable */
function heuristicExtract(text: string, conversationId: string, date: string): ExtractedEvent[] {
  const events: ExtractedEvent[] = [];
  const lower = text.toLowerCase();

  const patterns: Array<{ keywords: string[]; category: string; severity: Severity; escalation: boolean }> = [
    { keywords: ["check-in", "check in", "cannot access", "locked out", "key", "lockbox"], category: "check_in", severity: "high", escalation: true },
    { keywords: ["broken", "not working", "leak", "flood", "maintenance"], category: "maintenance", severity: "medium", escalation: false },
    { keywords: ["dirty", "not clean", "cleaning"], category: "cleaning", severity: "medium", escalation: false },
    { keywords: ["refund", "compensation", "money back"], category: "refund", severity: "high", escalation: true },
    { keywords: ["review", "complaint", "terrible", "awful"], category: "review", severity: "medium", escalation: true },
    { keywords: ["noise", "loud", "party"], category: "noise", severity: "medium", escalation: false }
  ];

  for (const p of patterns) {
    if (p.keywords.some((kw) => lower.includes(kw))) {
      events.push({
        id: randomUUID(),
        conversationId,
        date,
        category: p.category,
        severity: p.severity,
        status: "open",
        escalationFlag: p.escalation,
        refundRisk: p.category === "refund",
        reviewRisk: p.category === "review",
        guestSentiment: "unknown",
        shortSummary: `${p.category} issue detected`,
        confidence: 0.5,
        createdAt: new Date().toISOString()
      });
      break; // One event per conversation for heuristic
    }
  }

  return events;
}

export async function runExtraction(params: {
  date: string;
  maxConversations?: number;
}): Promise<{ extractedEventCount: number; conversationsProcessed: number }> {
  const settings = await getRuntimeSettings();
  const { date, maxConversations = 100 } = params;

  const conversations = await listConversations({ date, limit: maxConversations });
  if (conversations.length === 0) {
    return { extractedEventCount: 0, conversationsProcessed: 0 };
  }

  // Skip already-extracted conversations
  const allEvents = await readCollection<ExtractedEvent>("extracted_events");
  const processedIds = new Set(allEvents.filter((e) => e.date === date).map((e) => e.conversationId));
  const toProcess = conversations.filter((c) => !processedIds.has(c.id));

  if (toProcess.length === 0) {
    return { extractedEventCount: 0, conversationsProcessed: 0 };
  }

  const newEvents: ExtractedEvent[] = [];

  if (settings.openaiApiKey) {
    // Batch up to 10 conversations per OpenAI call
    const BATCH = 10;
    for (let i = 0; i < toProcess.length; i += BATCH) {
      const batch = toProcess.slice(i, i + BATCH);
      const prompt = buildExtractionPrompt(batch.map((c) => ({ id: c.id, rawText: c.rawText })));

      try {
        const resp = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${settings.openaiApiKey}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            model: settings.openaiModel,
            messages: [
              { role: "system", content: "You are an STR operations analyst. Return only valid JSON." },
              { role: "user", content: prompt }
            ],
            temperature: 0.1,
            max_tokens: 2000
          })
        });

        if (resp.ok) {
          const body = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
          const text = body.choices?.[0]?.message?.content ?? "";
          const parsed = extractJsonFromText(text) as { events?: RawEvent[] } | null;

          if (parsed?.events && Array.isArray(parsed.events)) {
            for (const rawEvent of parsed.events) {
              // Try to link to a specific conversation or assign to the batch generally
              newEvents.push(normaliseEvent(rawEvent, batch[0]!.id, date));
            }
          }
        }
      } catch {
        // Fall through to heuristic for this batch
        for (const conv of batch) {
          newEvents.push(...heuristicExtract(conv.rawText, conv.id, date));
        }
      }
    }
  } else {
    // No OpenAI key — use heuristics
    for (const conv of toProcess) {
      newEvents.push(...heuristicExtract(conv.rawText, conv.id, date));
    }
  }

  if (newEvents.length > 0) {
    const existing = await readCollection<ExtractedEvent>("extracted_events");
    await writeCollection("extracted_events", [...existing, ...newEvents]);
  }

  return { extractedEventCount: newEvents.length, conversationsProcessed: toProcess.length };
}

export async function listExtractedEvents(filters: {
  date?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
}): Promise<ExtractedEvent[]> {
  const all = await readCollection<ExtractedEvent>("extracted_events");
  return all
    .filter((e) => {
      if (filters.date) return e.date === filters.date;
      if (filters.dateFrom && e.date < filters.dateFrom) return false;
      if (filters.dateTo && e.date > filters.dateTo) return false;
      return true;
    })
    .slice(-(filters.limit ?? 1000));
}
