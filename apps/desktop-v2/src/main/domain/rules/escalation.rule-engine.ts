import type { ExtractedEvent } from "../../../shared/schemas";

export type EscalationDecision =
  | { escalate: false }
  | { escalate: true; priority: "normal" | "urgent" | "critical"; reason: string };

const CRITICAL_CATEGORIES = new Set([
  "access",
  "check_in",
  "safety",
  "fire",
  "flood",
  "emergency"
]);

const URGENT_CATEGORIES = new Set([
  "maintenance",
  "cleaning",
  "guest_issue",
  "noise",
  "refund",
  "review"
]);

export function evaluateEscalation(event: ExtractedEvent): EscalationDecision {
  if (!event.escalationFlag) return { escalate: false };

  const cat = event.category.toLowerCase();

  // Critical: same-day check-in access failure, safety, flooding, etc.
  if (event.severity === "critical" || CRITICAL_CATEGORIES.has(cat)) {
    return {
      escalate: true,
      priority: "critical",
      reason: `Critical ${cat} issue — immediate action required`
    };
  }

  // Urgent: refund or review risk, high-severity in urgent categories
  if (event.refundRisk || event.reviewRisk) {
    return {
      escalate: true,
      priority: "urgent",
      reason: event.refundRisk ? "Refund risk detected" : "Review risk detected"
    };
  }

  if (event.severity === "high" && URGENT_CATEGORIES.has(cat)) {
    return {
      escalate: true,
      priority: "urgent",
      reason: `High-severity ${cat} issue requiring prompt attention`
    };
  }

  // Angry / frustrated guests with medium+ severity
  if (
    (event.guestSentiment === "angry" || event.guestSentiment === "frustrated") &&
    (event.severity === "medium" || event.severity === "high")
  ) {
    return {
      escalate: true,
      priority: "urgent",
      reason: `${event.guestSentiment} guest — ${cat} issue`
    };
  }

  // Normal escalation for everything else flagged
  return {
    escalate: true,
    priority: "normal",
    reason: `Flagged ${cat} issue: ${event.shortSummary.slice(0, 80)}`
  };
}
