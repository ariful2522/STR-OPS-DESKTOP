export type EscalationInput = {
  category: string;
  severity: "low" | "medium" | "high" | "critical";
  sameDayTurnoverRisk?: boolean;
  reviewRisk?: boolean;
  refundRisk?: boolean;
};

export type EscalationDecision = {
  escalation_flag: boolean;
  reason: string;
  priority: "normal" | "urgent" | "critical";
};

const CRITICAL_CATEGORIES = new Set([
  "access_issue",
  "lock_issue",
  "safety_issue",
  "cleaner_issue",
  "maintenance"
]);

export function evaluateEscalation(input: EscalationInput): EscalationDecision {
  if (input.sameDayTurnoverRisk) {
    return { escalation_flag: true, reason: "Same-day turnover risk", priority: "critical" };
  }

  if (CRITICAL_CATEGORIES.has(input.category) && (input.severity === "high" || input.severity === "critical")) {
    return { escalation_flag: true, reason: `High-impact ${input.category} incident`, priority: "urgent" };
  }

  if (input.reviewRisk || input.refundRisk) {
    return { escalation_flag: true, reason: "Refund or review risk detected", priority: "urgent" };
  }

  return { escalation_flag: false, reason: "No immediate escalation criteria met", priority: "normal" };
}
